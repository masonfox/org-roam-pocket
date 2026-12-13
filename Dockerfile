# Placeholder production image for the `docker-build` check (task 1.3).
# Replaced by the real multi-stage image (API + PWA, git, openssh-client) in batch 2 (task 2.6).
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
WORKDIR /app
COPY package.json ./
USER node
CMD ["node", "-e", "console.log('org-roam-pocket placeholder image')"]
