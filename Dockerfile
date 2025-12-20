# Use Node.js LTS version
FROM node:20-slim

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install all dependencies (including devDependencies for tsx)
RUN npm ci

# Copy server files
COPY server.ts ./
COPY tsconfig.json ./

# Expose port (Cloud Run will set PORT env var)
EXPOSE 8080

# Set PORT for Cloud Run (default, can be overridden)
ENV PORT=8080
ENV NODE_ENV=production

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:8080/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Run the server using tsx (from node_modules)
CMD ["npx", "tsx", "server.ts"]

