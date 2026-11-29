# syntax=docker/dockerfile:1

# Node version per architecture. Lab Dash runs on the current Node LTS, except on
# 32-bit ARM (linux/arm/v7): Node 22 is the last release line with 32-bit builds.
ARG NODE_VERSION=26
ARG NODE_VERSION_32BIT=22

FROM node:${NODE_VERSION}-slim AS node-amd64
FROM node:${NODE_VERSION}-slim AS node-arm64
FROM node:${NODE_VERSION_32BIT}-slim AS node-arm
# TARGETARCH is set by BuildKit to the architecture being built: amd64, arm64 or arm
FROM node-${TARGETARCH} AS node-base

# Build (Backend)
FROM node-base AS backend-build

WORKDIR /usr/src/app
COPY ./backend ./

# Check architecture and install Python 3 for ARM
RUN apt-get update && \
    ARCH=$(uname -m) && \
    echo "Detected architecture: $ARCH" && \
    if [ "$ARCH" = "armv7l" ] || [ "$ARCH" = "armhf" ] || [ "$ARCH" = "arm" ]; then \
      echo "Installing Python 3 for ARM architecture" && \
      apt-get install -y python3 python3-pip; \
    else \
      echo "Skipping Python 3 installation for architecture: $ARCH"; \
    fi

RUN npm install --omit-optional
RUN npm run build

# Build (Frontend)
FROM node-base AS frontend-build
WORKDIR /usr/src/app
# Copy root package.json for version access
COPY ./package.json ../package.json
COPY ./frontend ./
RUN npm install
ENV NODE_ENV=production
RUN npm run build

# Deploy (Backend)
FROM node-base AS backend-deploy

WORKDIR /app
ENV NODE_ENV=production
EXPOSE 2022

# Install runtime dependencies and Python 3 for ARM
RUN apt-get update && \
    apt-get install -y iputils-ping lm-sensors ca-certificates && \
    ARCH=$(uname -m) && \
    echo "Detected architecture: $ARCH" && \
    if [ "$ARCH" = "armv7l" ] || [ "$ARCH" = "armhf" ] || [ "$ARCH" = "arm" ]; then \
      echo "Installing Python 3 for ARM architecture" && \
      apt-get install -y python3 python3-pip; \
    fi

COPY --from=backend-build /usr/src/app/dist/config ../config
COPY --from=backend-build /usr/src/app/dist/index.js ./
COPY --from=backend-build /usr/src/app/dist/package.json ./
COPY --from=frontend-build /usr/src/app/dist ./public
RUN npm i --omit-dev --omit-optional
CMD [ "node", "index.js" ]
