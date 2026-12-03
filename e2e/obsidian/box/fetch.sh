#!/bin/sh
# Fetches the box image's downloads into dl/ and checks them (run on the host before `cf deploy`; the image build
# copies them in, so it needs no TLS from inside the build).
set -e
cd "$(dirname "$0")" && mkdir -p dl && cd dl
curl -fLo node-v24.22.1-linux-x64.tar.xz https://nodejs.org/dist/v24.22.1/node-v24.22.1-linux-x64.tar.xz
curl -fLo obsidian-1.14.5.tar.gz https://github.com/obsidianmd/obsidian-releases/releases/download/v1.14.5/obsidian-1.14.5.tar.gz
shasum -a 256 -c <<SUMS
6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6  node-v24.22.1-linux-x64.tar.xz
1bc6547c889d7d02c3f2c5b55884cba14980bfac4ada32c0bdc6ec6db542aaf8  obsidian-1.14.5.tar.gz
SUMS
