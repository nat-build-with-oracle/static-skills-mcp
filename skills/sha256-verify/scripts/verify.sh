#!/bin/sh
# usage: verify.sh https://nat-build-with-oracle.github.io/static-skills-mcp
set -eu
site=${1%/}
curl -fsS "$site/.well-known/agent-skills/index.json" |
  python3 -c 'import json,sys; [print(s["name"], s["url"], s["digest"]) for s in json.load(sys.stdin)["skills"]]' |
  while read -r name url digest; do
    case $url in http*) u=$url ;; /*) u=$site$url ;; *) u=$site/.well-known/agent-skills/$url ;; esac
    got="sha256:$(curl -fsS "$u" | shasum -a 256 | cut -d' ' -f1)"
    [ "$got" = "$digest" ] && echo "$name  OK" || echo "$name  MISMATCH"
  done
