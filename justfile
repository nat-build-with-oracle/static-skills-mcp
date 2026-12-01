# static-skills-mcp — Agent Skills over MCP from static files

site := "https://nat-build-with-oracle.github.io/static-skills-mcp/"

# list recipes
default:
    @just --list

# install deps
install:
    npm install

# build docs/ from skills/
build:
    node build.mjs

# test the local build over stdio MCP
test: build
    node test.mjs docs

# test the live Pages site
test-live:
    node test.mjs {{site}}

# run the MCP server on stdio (default: live site; pass a folder or URL)
serve target=site:
    node mcp.mjs {{target}}

# add the server to Claude Code at user scope
mcp-add:
    claude mcp add -s user static-skills -- node "{{justfile_directory()}}/mcp.mjs"

# new skill folder with SKILL.md
new name:
    #!/bin/sh
    set -eu
    d=skills/{{name}}
    [ -e "$d" ] && { echo "$d exists"; exit 1; }
    mkdir -p "$d"
    printf -- '---\nname: %s\ndescription: TODO what it does. Use when the user says "...".\n---\n\n# %s\n\nTODO steps.\n' {{name}} {{name}} > "$d/SKILL.md"
    echo "created $d/SKILL.md"

# build, test, commit docs/ and push (Pages rebuilds itself)
deploy msg="update skills": test
    git add -A
    git commit -m "{{msg}}" || echo "nothing to commit"
    git push

# Pages build status + HTTP codes of the key URLs
status:
    #!/bin/sh
    gh api repos/nat-build-with-oracle/static-skills-mcp/pages/builds/latest --jq '"pages: \(.status) commit=\(.commit[0:7]) \(.updated_at)"'
    for u in "" llms.txt .well-known/agent-skills/index.json; do echo "$(curl -s -o /dev/null -w '%{http_code}' {{site}}$u) /$u"; done
    echo "POST $(curl -s -o /dev/null -X POST -w '%{http_code}' {{site}}) (405 = static, expected)"

# check skills from the GET index only (no MCP)
verify-get:
    sh skills/sha256-verify/scripts/verify.sh {{site}}
