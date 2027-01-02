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

# The build stages run on the machine doing the build (BUILDPLATFORM), not on the
# architecture being built. Their output is the same for every architecture, a JS
# bundle and static files, so a multi-arch build compiles it natively instead of
# running npm and the compilers under QEMU emulation, which is slow and crashes.
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-slim AS build-amd64
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-slim AS build-arm64
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION_32BIT}-slim AS build-arm
# BUILDARCH is set by BuildKit to the architecture of the machine doing the build
FROM build-${BUILDARCH} AS build-base

# Build (Backend)
FROM build-base AS backend-build

WORKDIR /usr/src/app
COPY ./backend ./

# Install Python 3 when the build machine itself is 32-bit ARM, to compile native modules
RUN apt-get update && \
    ARCH=$(uname -m) && \
    echo "Detected architecture: $ARCH" && \
    if [ "$ARCH" = "armv7l" ] || [ "$ARCH" = "armhf" ] || [ "$ARCH" = "arm" ]; then \
      echo "Installing Python 3 for ARM architecture" && \
      apt-get install -y python3 python3-pip; \
    else \
      echo "Skipping Python 3 installation for architecture: $ARCH"; \
    fi

# No --omit=optional here: esbuild's binary is an optional dependency
RUN npm install
RUN npm run build

# Build (Frontend)
FROM build-base AS frontend-build
WORKDIR /usr/src/app
# Copy root package.json for version access
COPY ./package.json ../package.json
COPY ./frontend ./
RUN npm install
ENV NODE_ENV=production
RUN npm run build

# Runtime dependencies (Backend)
# Installed on the build machine and copied into the image of every architecture, so that
# no npm runs under QEMU, where Node 26 crashes with "Illegal instruction". The only native
# dependency, bcrypt, ships prebuilt binaries for every architecture. --ignore-scripts stops
# it from compiling one for the build machine, which it would then load instead.
FROM build-base AS backend-deps
WORKDIR /usr/src/app
ENV NODE_ENV=production
COPY ./backend/package.json ./
RUN npm i --omit=dev --ignore-scripts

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
COPY --from=backend-deps /usr/src/app/node_modules ./node_modules
CMD [ "node", "index.js" ]
