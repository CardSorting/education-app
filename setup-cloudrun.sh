#!/bin/bash

# Cloud Run Programmatic Setup Script
# This script sets up everything needed for Cloud Run deployment
# Usage: ./setup-cloudrun.sh [PROJECT_ID] [REGION] [REPLICATE_TOKEN] [API_KEY]

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
PROJECT_ID=${1:-$(gcloud config get-value project 2>/dev/null)}
REGION=${2:-us-central1}
SERVICE_NAME="education-app-server"
IMAGE_NAME="gcr.io/${PROJECT_ID}/${SERVICE_NAME}"

# Check if gcloud is installed
if ! command -v gcloud &> /dev/null; then
  echo -e "${RED}Error: gcloud CLI is not installed.${NC}"
  echo "Install it from: https://cloud.google.com/sdk/docs/install"
  exit 1
fi

# Check if user is authenticated
if ! gcloud auth list --filter=status:ACTIVE --format="value(account)" | grep -q .; then
  echo -e "${YELLOW}Not authenticated. Running gcloud auth login...${NC}"
  gcloud auth login
fi

# Validate project ID
if [ -z "$PROJECT_ID" ]; then
  echo -e "${RED}Error: PROJECT_ID not provided and no default project set.${NC}"
  echo "Usage: ./setup-cloudrun.sh [PROJECT_ID] [REGION] [REPLICATE_TOKEN] [API_KEY]"
  echo "Or set default: gcloud config set project YOUR_PROJECT_ID"
  exit 1
fi

echo -e "${GREEN}Setting up Cloud Run deployment for project: ${PROJECT_ID}${NC}"
echo "Region: $REGION"
echo "Service: $SERVICE_NAME"
echo ""

# Set the project
echo -e "${YELLOW}[1/8] Setting GCP project...${NC}"
gcloud config set project "$PROJECT_ID"
echo -e "${GREEN}✓ Project set to ${PROJECT_ID}${NC}"
echo ""

# Enable required APIs
echo -e "${YELLOW}[2/8] Enabling required APIs...${NC}"
APIS=(
  "cloudbuild.googleapis.com"
  "run.googleapis.com"
  "containerregistry.googleapis.com"
  "secretmanager.googleapis.com"
  "cloudresourcemanager.googleapis.com"
)

for api in "${APIS[@]}"; do
  echo "  Enabling $api..."
  gcloud services enable "$api" --project="$PROJECT_ID" 2>/dev/null || true
done
echo -e "${GREEN}✓ APIs enabled${NC}"
echo ""

# Wait for APIs to be fully enabled
echo "Waiting for APIs to propagate..."
sleep 10

# Set up secrets (optional)
if [ -n "$3" ] || [ -n "$4" ]; then
  echo -e "${YELLOW}[3/8] Setting up secrets in Secret Manager...${NC}"
  
  # Create REPLICATE_API_TOKEN secret if provided
  if [ -n "$3" ]; then
    echo "  Creating REPLICATE_API_TOKEN secret..."
    if gcloud secrets describe replicate-api-token --project="$PROJECT_ID" &>/dev/null; then
      echo -n "$3" | gcloud secrets versions add replicate-api-token --data-file=- --project="$PROJECT_ID"
      echo -e "  ${GREEN}✓ Updated existing secret${NC}"
    else
      echo -n "$3" | gcloud secrets create replicate-api-token --data-file=- --project="$PROJECT_ID"
      echo -e "  ${GREEN}✓ Created new secret${NC}"
    fi
  fi
  
  # Create API_KEY secret if provided
  if [ -n "$4" ]; then
    echo "  Creating API_KEY secret..."
    if gcloud secrets describe api-key --project="$PROJECT_ID" &>/dev/null; then
      echo -n "$4" | gcloud secrets versions add api-key --data-file=- --project="$PROJECT_ID"
      echo -e "  ${GREEN}✓ Updated existing secret${NC}"
    else
      echo -n "$4" | gcloud secrets create api-key --data-file=- --project="$PROJECT_ID"
      echo -e "  ${GREEN}✓ Created new secret${NC}"
    fi
  fi
  
  # Grant Cloud Run service account access to secrets
  PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format="value(projectNumber)")
  SERVICE_ACCOUNT="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
  
  echo "  Granting service account access to secrets..."
  if [ -n "$3" ]; then
    gcloud secrets add-iam-policy-binding replicate-api-token \
      --member="serviceAccount:${SERVICE_ACCOUNT}" \
      --role="roles/secretmanager.secretAccessor" \
      --project="$PROJECT_ID" 2>/dev/null || true
  fi
  
  if [ -n "$4" ]; then
    gcloud secrets add-iam-policy-binding api-key \
      --member="serviceAccount:${SERVICE_ACCOUNT}" \
      --role="roles/secretmanager.secretAccessor" \
      --project="$PROJECT_ID" 2>/dev/null || true
  fi
  
  echo -e "${GREEN}✓ Secrets configured${NC}"
else
  echo -e "${YELLOW}[3/8] Skipping secrets setup (not provided)${NC}"
  echo "  You can set them later or use --set-env-vars during deployment"
fi
echo ""

# Build Docker image for linux/amd64 (Cloud Run requirement)
echo -e "${YELLOW}[4/8] Building Docker image...${NC}"
docker build --platform linux/amd64 -t "$IMAGE_NAME:latest" .
echo -e "${GREEN}✓ Image built${NC}"
echo ""

# Push to Container Registry
echo -e "${YELLOW}[5/8] Pushing image to Container Registry...${NC}"
docker push "$IMAGE_NAME:latest"
echo -e "${GREEN}✓ Image pushed${NC}"
echo ""

# Deploy to Cloud Run
echo -e "${YELLOW}[6/8] Deploying to Cloud Run...${NC}"

# Build deployment command
DEPLOY_CMD="gcloud run deploy $SERVICE_NAME \
  --image $IMAGE_NAME:latest \
  --region $REGION \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 512Mi \
  --cpu 1 \
  --timeout 540 \
  --max-instances 10 \
  --min-instances 0"

# Add secrets if they exist
if gcloud secrets describe replicate-api-token --project="$PROJECT_ID" &>/dev/null; then
  DEPLOY_CMD="$DEPLOY_CMD --set-secrets REPLICATE_API_TOKEN=replicate-api-token:latest"
fi

if gcloud secrets describe api-key --project="$PROJECT_ID" &>/dev/null; then
  DEPLOY_CMD="$DEPLOY_CMD --set-secrets API_KEY=api-key:latest"
fi

# Execute deployment
eval $DEPLOY_CMD

echo -e "${GREEN}✓ Service deployed${NC}"
echo ""

# Get service URL
echo -e "${YELLOW}[7/8] Retrieving service URL...${NC}"
SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" \
  --region="$REGION" \
  --project="$PROJECT_ID" \
  --format='value(status.url)')

if [ -n "$SERVICE_URL" ]; then
  echo -e "${GREEN}✓ Service URL: ${SERVICE_URL}${NC}"
else
  echo -e "${RED}✗ Could not retrieve service URL${NC}"
fi
echo ""

# Test health endpoint
echo -e "${YELLOW}[8/8] Testing health endpoint...${NC}"
if [ -n "$SERVICE_URL" ]; then
  sleep 5  # Wait for service to be ready
  if curl -f -s "${SERVICE_URL}/health" > /dev/null; then
    echo -e "${GREEN}✓ Health check passed${NC}"
  else
    echo -e "${YELLOW}⚠ Health check failed (service may still be starting)${NC}"
  fi
else
  echo -e "${YELLOW}⚠ Skipping health check (no service URL)${NC}"
fi
echo ""

# Summary
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}Setup Complete!${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo "Service Details:"
echo "  Name: $SERVICE_NAME"
echo "  Region: $REGION"
echo "  Project: $PROJECT_ID"
if [ -n "$SERVICE_URL" ]; then
  echo "  URL: $SERVICE_URL"
  echo ""
  echo "Next Steps:"
  echo "  1. Update your client VITE_API_BASE_URL:"
  echo "     export VITE_API_BASE_URL=$SERVICE_URL"
  echo ""
  echo "  2. Test the API:"
  echo "     curl $SERVICE_URL/health"
  echo ""
  echo "  3. View logs:"
  echo "     gcloud run services logs read $SERVICE_NAME --region $REGION"
fi
echo ""

