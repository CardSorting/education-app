#!/bin/bash

# Cloud Run Deployment Script
# Usage: ./deploy.sh [PROJECT_ID] [REGION]

set -e

PROJECT_ID=${1:-$(gcloud config get-value project 2>/dev/null)}
REGION=${2:-us-central1}

if [ -z "$PROJECT_ID" ]; then
  echo "Error: PROJECT_ID not provided and no default project set."
  echo "Usage: ./deploy.sh [PROJECT_ID] [REGION]"
  echo "Or set default: gcloud config set project YOUR_PROJECT_ID"
  exit 1
fi

echo "Deploying to project: $PROJECT_ID"
echo "Region: $REGION"
echo ""

# Check if required APIs are enabled
echo "Checking required APIs..."
gcloud services enable cloudbuild.googleapis.com --project=$PROJECT_ID 2>/dev/null || true
gcloud services enable run.googleapis.com --project=$PROJECT_ID 2>/dev/null || true
gcloud services enable containerregistry.googleapis.com --project=$PROJECT_ID 2>/dev/null || true

# Submit build
echo "Building and deploying..."
gcloud builds submit --config cloudbuild.yaml --project=$PROJECT_ID

# Get service URL
SERVICE_URL=$(gcloud run services describe education-app-server \
  --region=$REGION \
  --project=$PROJECT_ID \
  --format='value(status.url)' 2>/dev/null || echo "")

if [ -n "$SERVICE_URL" ]; then
  echo ""
  echo "✅ Deployment successful!"
  echo "Service URL: $SERVICE_URL"
  echo ""
  echo "Test health check:"
  echo "curl $SERVICE_URL/health"
  echo ""
  echo "Update your client VITE_API_BASE_URL to: $SERVICE_URL"
else
  echo ""
  echo "⚠️  Deployment completed, but could not retrieve service URL."
  echo "Check Cloud Run console for the service URL."
fi

