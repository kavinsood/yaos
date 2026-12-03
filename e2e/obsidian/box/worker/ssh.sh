#!/bin/sh
# Turns on SSH for the box applications and installs the bench key (cf deploy cannot set these for durable-object
# applications). Run after every deploy: ./ssh.sh
set -e
export CLOUDFLARE_ACCOUNT_ID=e142a43bd0cd02aa1d554f727b5f0b6c
key="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGhT07ThItYrijXftAqDMdpshRyxKjLDOte+hA5Mca/N"
body=$(printf '{"configuration":{"wrangler_ssh":{"enabled":true},"authorized_keys":[{"name":"yaos-bench","public_key":"%s"}]}}' "$key")
for app in yaos-bench-dev yaos-bench-soak; do
	id=$(cf containers applications list --profile yaos-bench | jq -r --arg n "$app" '.[] | select(.name == $n) | .id')
	cf containers applications edit "$id" --profile yaos-bench --body "$body" > /dev/null
	echo "$app $id: ssh on"
done
