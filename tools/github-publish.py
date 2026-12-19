#!/usr/bin/env python3
"""Publish a clean snapshot of this repository to GitHub via the REST API.

Token is read from a secret file (never hard-coded, never printed):
  default: ~/.dsh/secrets/github-token
  override: GITHUB_TOKEN_FILE=/path/to/file

Why API instead of `git push`: on some hosts github.com:443 is unreachable
while api.github.com works. This script builds a sanitized snapshot (no
HANDOFF.md, docs/plans, docs/specs, site/, __pycache__, .workflow) and
creates/updates main + a release/tag through the Git Data API.

Usage:
  python3 tools/github-publish.py --version 0.3.83
  python3 tools/github-publish.py --version 0.3.83 --release
"""
import argparse
import base64
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OWNER = 'lfslang'
REPO = 'dsh-session-split'
API = f'https://api.github.com/repos/{OWNER}/{REPO}'
EXCLUDE_TOP = {'HANDOFF.md', 'site', '.git', '.workflow', 'node_modules'}
EXCLUDE_DIRS = {'docs/plans', 'docs/specs'}
BINARY_EXT = {'.png', '.jpg', '.jpeg', '.gif', '.ico', '.zip', '.gz', '.tgz', '.woff', '.woff2'}


def token_from_file():
    path = Path(os.environ.get('GITHUB_TOKEN_FILE', os.path.expanduser('~/.dsh/secrets/github-token')))
    token = path.read_text().strip()
    if not token:
        raise SystemExit(f'empty token file: {path}')
    return token


def request(method, url, token, data=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, method=method, headers={
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'dsh-split-publisher',
        'Content-Type': 'application/json',
    })
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            return resp.status, json.loads(resp.read() or b'{}')
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b'{}')


def snapshot_files():
    files = []
    for p in sorted(ROOT.rglob('*')):
        if not p.is_file():
            continue
        rel = p.relative_to(ROOT).as_posix()
        parts = rel.split('/')
        if parts[0] in EXCLUDE_TOP:
            continue
        if any(rel.startswith(d + '/') for d in EXCLUDE_DIRS):
            continue
        if '__pycache__' in parts or p.suffix == '.pyc':
            continue
        files.append((p, rel))
    return files


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--version', required=True)
    ap.add_argument('--release', action='store_true')
    args = ap.parse_args()
    version = args.version.lstrip('v')
    token = token_from_file()

    status, repo = request('GET', API, token)
    if status != 200:
        raise SystemExit(f'GET repo failed: {status} {repo.get("message")}')
    default_branch = repo.get('default_branch') or 'main'
    status, ref = request('GET', f'{API}/git/ref/heads/{default_branch}', token)
    parent = ref.get('object', {}).get('sha') if status == 200 else None
    if not parent:
        raise SystemExit('repository has no commits; initialize it first (bootstrap commit)')

    files = snapshot_files()
    tree = []
    for path, rel in files:
        raw = path.read_bytes()
        if path.suffix.lower() in BINARY_EXT:
            data = {'content': base64.b64encode(raw).decode(), 'encoding': 'base64'}
        else:
            try:
                data = {'content': raw.decode('utf-8'), 'encoding': 'utf-8'}
            except UnicodeDecodeError:
                data = {'content': base64.b64encode(raw).decode(), 'encoding': 'base64'}
        status, blob = request('POST', f'{API}/git/blobs', token, data)
        if status not in (200, 201):
            raise SystemExit(f'blob failed for {rel}: {status} {blob.get("message")}')
        tree.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': blob['sha']})
    status, tree_res = request('POST', f'{API}/git/trees', token, {'tree': tree})
    if status not in (200, 201):
        raise SystemExit(f'tree failed: {status} {tree_res.get("message")}')
    status, commit_res = request('POST', f'{API}/git/commits', token, {
        'message': f'DSH Split View v{version}',
        'tree': tree_res['sha'],
        'parents': [parent],
        'author': {'name': 'lfslang', 'email': 'lfslang@163.com'},
        'committer': {'name': 'lfslang', 'email': 'lfslang@163.com'},
    })
    if status not in (200, 201):
        raise SystemExit(f'commit failed: {status} {commit_res.get("message")}')
    commit_sha = commit_res['sha']
    status, upd = request('PATCH', f'{API}/git/refs/heads/{default_branch}', token, {'sha': commit_sha, 'force': False})
    if status != 200:
        raise SystemExit(f'update main failed: {status} {upd.get("message")}')
    tag = f'v{version}'
    status, existing_tag = request('GET', f'{API}/git/ref/tags/{tag}', token)
    if status == 200:
        status, tag_res = request('PATCH', f'{API}/git/refs/tags/{tag}', token, {'sha': commit_sha, 'force': True})
        if status != 200:
            raise SystemExit(f'update tag failed: {status} {tag_res.get("message")}')
    else:
        status, tag_res = request('POST', f'{API}/git/refs', token, {'ref': f'refs/tags/{tag}', 'sha': commit_sha})
        if status not in (200, 201):
            raise SystemExit(f'create tag failed: {status} {tag_res.get("message")}')
    print('github:', f'https://github.com/{OWNER}/{REPO}', 'commit:', commit_sha, 'files:', len(files), 'tag:', tag)
    if args.release:
        status, existing = request('GET', f'{API}/releases/tags/{tag}', token)
        if status == 200:
            print('release exists:', existing.get('html_url'))
            return
        body = ''
        changelog = ROOT / 'CHANGELOG.md'
        if changelog.exists():
            text = changelog.read_text()
            marker = f'## {version}'
            if marker in text:
                body = '## ' + version + text.split(marker, 1)[1]
                for nxt in ('\n## ',):
                    if nxt in body:
                        body = body.split(nxt, 1)[0]
                body = body.strip() + '\n\n完整说明见 README。'
        status, rel = request('POST', f'{API}/releases', token, {
            'tag_name': tag, 'target_commitish': default_branch,
            'name': f'DSH Split View v{version}', 'body': body,
            'draft': False, 'prerelease': False,
        })
        if status not in (200, 201):
            raise SystemExit(f'release failed: {status} {rel.get("message")}')
        print('release:', rel.get('html_url'))


if __name__ == '__main__':
    main()
