# Playwright base image: Chromium and its system libraries are already installed.
# The tag must match the playwright-core version in package.json (1.49.1).
FROM mcr.microsoft.com/playwright:v1.49.1-jammy

ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .

# Run as the non-root user that ships with the base image.
RUN chown -R pwuser:pwuser /app
USER pwuser

EXPOSE 10000
CMD ["node", "server.js"]
