# Allowance MCP server (Streamable HTTP) for remote agents such as Grok.
# Coolify: Dockerfile build pack, port 8787. Required env: ALLOWANCE_SERVER_SECRET (derives agent keys; never rotate it).
# Optional legacy single agent: ALLOWANCE_ADDRESS, ALLOWANCE_AGENT_KEY, ALLOWANCE_MCP_TOKEN.
FROM node:24-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/mcp/package.json packages/mcp/
RUN pnpm install --frozen-lockfile --filter @allowance/mcp...
COPY deployments deployments
COPY packages/core/src packages/core/src
COPY packages/mcp/src packages/mcp/src
ENV NODE_ENV=production PORT=8787 ALLOWANCE_CHAIN=sepolia PUBLIC_URL=https://allowance.rahatcodes.com
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
USER node
CMD ["node", "--import", "tsx", "packages/mcp/src/index.ts", "--http"]
