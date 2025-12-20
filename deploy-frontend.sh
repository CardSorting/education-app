#!/bin/bash

# Frontend Cloud Run Deployment Script
# Usage: ./deploy-frontend.sh [PROJECT_ID] [REGION] [BACKEND_URL]

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

PROJECT_ID=${1:-$(gcloud config get-value project 2>/dev/null)}
REGION=${2:-us-central1}
BACKEND_URL=${3:-"https://education-app-server-ko73eq7jya-uc.a.run.app"}
GEMINI_API_KEY=${4:-""}
SERVICE_NAME="education-app-frontend"
IMAGE_NAME="gcr.io/${PROJECT_ID}/${SERVICE_NAME}"

if [ -z "$PROJECT_ID" ]; then
  echo -e "${RED}Error: PROJECT_ID not provided and no default project set.${NC}"
  echo "Usage: ./deploy-frontend.sh [PROJECT_ID] [REGION] [BACKEND_URL] [GEMINI_API_KEY]"
  exit 1
fi

# Try to get API key from .env file if not provided
if [ -z "$GEMINI_API_KEY" ] && [ -f .env ]; then
  GEMINI_API_KEY=$(grep "^GEMINI_API_KEY=" .env | cut -d '=' -f2- | tr -d '"' | tr -d "'" | xargs)
fi

if [ -z "$GEMINI_API_KEY" ]; then
  echo -e "${YELLOW}Warning: GEMINI_API_KEY not provided. Content generation will not work.${NC}"
  echo "You can provide it as the 4th argument or set it in .env file"
  read -p "Continue anyway? (y/n) " -n 1 -r
  echo
  if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    exit 1
  fi
fi

echo -e "${GREEN}Deploying frontend to Cloud Run${NC}"
echo "Project: $PROJECT_ID"
echo "Region: $REGION"
echo "Backend URL: $BACKEND_URL"
echo ""

# Set project
echo -e "${YELLOW}[1/4] Setting GCP project...${NC}"
gcloud config set project "$PROJECT_ID"
echo -e "${GREEN}✓ Project set${NC}"
echo ""

# Build Docker image
echo -e "${YELLOW}[2/4] Building Docker image...${NC}"
BUILD_ARGS="--platform linux/amd64 -f Dockerfile.frontend --build-arg VITE_API_BASE_URL=$BACKEND_URL"

if [ -n "$GEMINI_API_KEY" ]; then
  BUILD_ARGS="$BUILD_ARGS --build-arg GEMINI_API_KEY=$GEMINI_API_KEY"
fi

docker build $BUILD_ARGS -t "$IMAGE_NAME:latest" .
echo -e "${GREEN}✓ Image built${NC}"
echo ""

# Push to Container Registry
echo -e "${YELLOW}[3/4] Pushing image to Container Registry...${NC}"
docker push "$IMAGE_NAME:latest"
echo -e "${GREEN}✓ Image pushed${NC}"
echo ""

# Deploy to Cloud Run
echo -e "${YELLOW}[4/4] Deploying to Cloud Run...${NC}"
gcloud run deploy "$SERVICE_NAME" \
  --image "$IMAGE_NAME:latest" \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 512Mi \
  --cpu 1 \
  --timeout 300 \
  --max-instances 10 \
  --min-instances 0

echo -e "${GREEN}✓ Service deployed${NC}"
echo ""

# Get service URL
SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" \
  --region="$REGION" \
  --project="$PROJECT_ID" \
  --format='value(status.url)' 2>/dev/null || echo "")

if [ -n "$SERVICE_URL" ]; then
  echo -e "${GREEN}========================================${NC}"
  echo -e "${GREEN}Frontend Deployment Complete!${NC}"
  echo -e "${GREEN}========================================${NC}"
  echo ""
  echo "Frontend URL: $SERVICE_URL"
  echo "Backend URL: $BACKEND_URL"
  echo ""
  echo "Open in browser: $SERVICE_URL"
else
  echo -e "${YELLOW}⚠ Could not retrieve service URL${NC}"
  echo "Check Cloud Run console for the service URL"
fi

