# The real-Obsidian bench box (Cloudflare Containers, linux/amd64): the official Linux Obsidian tarball on a virtual X
# display, Node 24 for the harness and builds, git for the repo. Node and Obsidian come from the build context
# (dl/, fetched and checksum-verified on the host), so the build needs no TLS from inside. Each bench device is an
# Obsidian process with its own --user-data-dir and CDP port; the harness starts them.
FROM --platform=linux/amd64 debian:bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive DISPLAY=:99
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates xz-utils xvfb dbus-x11 xauth \
      libgtk-3-0 libnss3 libxss1 libasound2 libgbm1 libdrm2 libxshmfence1 libsecret-1-0 libnotify4 \
      fonts-dejavu-core fonts-noto-color-emoji procps tini git rsync socat curl jq less vim-tiny sudo \
    && rm -rf /var/lib/apt/lists/*
COPY dl/node-v24.22.1-linux-x64.tar.xz /tmp/node.tar.xz
RUN tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 && rm /tmp/node.tar.xz && node --version
COPY dl/obsidian-1.14.5.tar.gz /tmp/ob.tgz
RUN mkdir -p /opt/obsidian && tar -xzf /tmp/ob.tgz -C /opt/obsidian --strip-components=1 && rm /tmp/ob.tgz \
    && test -x /opt/obsidian/obsidian
RUN useradd -m -s /bin/bash bench && echo "bench ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/bench
COPY --chown=bench start.sh health.mjs /home/bench/box/
EXPOSE 8080
CMD ["/home/bench/box/start.sh"]
