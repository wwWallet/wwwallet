#!/bin/bash

set -e

docker compose up -d wallet-db
docker compose up -d kv-store

# Start optional gateway only when the submodule is present
if [ -f "privacy-gateway-server-go/Dockerfile" ]; then
    docker compose up -d gateway
else
    echo "Warning: privacy-gateway-server-go/Dockerfile not found; skipping gateway startup."
    echo "Run: git submodule update --init --recursive privacy-gateway-server-go"
fi

SERVICE=wallet-db
echo "Waiting for $SERVICE to be healthy..."
while true; do
    STATUS=$(docker inspect --format='{{.State.Health.Status}}' ${SERVICE})

    if [ "$STATUS" == "healthy" ]; then
        echo "$SERVICE is healthy!"
        break
    fi

    if [ "$STATUS" == "unhealthy" ]; then
        echo "$SERVICE failed to become healthy."
        exit 1
    fi

    echo "Current status: $STATUS"
    sleep 2
done

SERVICE=kv-store
echo "Waiting for $SERVICE to be healthy..."
while true; do
    STATUS=$(docker inspect --format='{{.State.Health.Status}}' ${SERVICE})

    if [ "$STATUS" == "healthy" ]; then
        echo "$SERVICE is healthy!"
        break
    fi

    if [ "$STATUS" == "unhealthy" ]; then
        echo "$SERVICE failed to become healthy."
        exit 1
    fi

    echo "Current status: $STATUS"
    sleep 2
done

FRONTEND_CMD="${FRONTEND_CMD:-yarn --cwd wallet-frontend run dev}"

yarn concurrently \
    --names "wallet-frontend,wallet-backend-server,wallet-issuer,wallet-verifier,vct-registry,wallet-as" \
    --prefix-colors "blueBright,greenBright,yellowBright,magentaBright,cyanBright,blue" \
    "$FRONTEND_CMD" \
    "yarn --cwd wallet-backend-server run dev" \
    "yarn --cwd wallet-issuer run dev" \
    "yarn --cwd wallet-verifier run dev" \
    "yarn --cwd vct-registry run dev" \
    "yarn --cwd wallet-as run dev"
