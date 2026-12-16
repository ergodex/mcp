# The stdio package in a container, for hosts that run MCP servers that way.
# No dependencies to install: the image is Node.js and the package's own files.
FROM node:22-alpine
WORKDIR /app
COPY package.json README.md LICENSE ./
COPY src ./src
USER node
ENTRYPOINT ["node", "src/index.js"]
