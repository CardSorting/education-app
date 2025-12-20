# Cloud Run Deployment Guide

This guide explains how to deploy the education-app server to Google Cloud Run.

## Prerequisites

1. Install [Google Cloud SDK](https://cloud.google.com/sdk/docs/install)
2. Authenticate: `gcloud auth login`
3. Set your project: `gcloud config set project YOUR_PROJECT_ID`
4. Enable required APIs:
   ```bash
   gcloud services enable cloudbuild.googleapis.com
   gcloud services enable run.googleapis.com
   gcloud services enable containerregistry.googleapis.com
   ```

## Environment Variables

Set the following secrets in Cloud Run (or use Secret Manager):

- `REPLICATE_API_TOKEN` - Your Replicate API token
- `API_KEY` - Your Google AI API key (optional, if using Gemini)

## Deployment Options

### Option 1: Deploy with Cloud Build (Recommended)

```bash
# Submit build to Cloud Build
gcloud builds submit --config cloudbuild.yaml
```

### Option 2: Manual Deployment

1. Build the Docker image:
   ```bash
   docker build -t gcr.io/YOUR_PROJECT_ID/education-app-server .
   ```

2. Push to Container Registry:
   ```bash
   docker push gcr.io/YOUR_PROJECT_ID/education-app-server
   ```

3. Deploy to Cloud Run:
   ```bash
   gcloud run deploy education-app-server \
     --image gcr.io/YOUR_PROJECT_ID/education-app-server \
     --region us-central1 \
     --platform managed \
     --allow-unauthenticated \
     --port 8080 \
     --memory 512Mi \
     --cpu 1 \
     --timeout 540 \
     --max-instances 10 \
     --set-env-vars PORT=8080,REPLICATE_API_TOKEN=your_token_here
   ```

### Option 3: Deploy with Environment Variables from Secret Manager

1. Create secrets:
   ```bash
   echo -n "your-replicate-token" | gcloud secrets create replicate-api-token --data-file=-
   echo -n "your-api-key" | gcloud secrets create api-key --data-file=-
   ```

2. Grant Cloud Run access:
   ```bash
   gcloud secrets add-iam-policy-binding replicate-api-token \
     --member="serviceAccount:YOUR_SERVICE_ACCOUNT@YOUR_PROJECT_ID.iam.gserviceaccount.com" \
     --role="roles/secretmanager.secretAccessor"
   ```

3. Deploy with secrets:
   ```bash
   gcloud run deploy education-app-server \
     --image gcr.io/YOUR_PROJECT_ID/education-app-server \
     --region us-central1 \
     --platform managed \
     --allow-unauthenticated \
     --port 8080 \
     --memory 512Mi \
     --cpu 1 \
     --timeout 540 \
     --max-instances 10 \
     --set-secrets REPLICATE_API_TOKEN=replicate-api-token:latest,API_KEY=api-key:latest
   ```

## Update Client Configuration

After deployment, update your client to use the Cloud Run URL:

1. Get the service URL:
   ```bash
   gcloud run services describe education-app-server --region us-central1 --format 'value(status.url)'
   ```

2. Update `services/gemini.ts`:
   ```typescript
   const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://your-service-url.run.app';
   ```

3. Set the environment variable in your Vite build:
   ```bash
   VITE_API_BASE_URL=https://your-service-url.run.app npm run build
   ```

## Monitoring

- View logs: `gcloud run services logs read education-app-server --region us-central1`
- View metrics: Visit Cloud Console > Cloud Run > education-app-server

## Health Check

The service exposes a health check endpoint at `/health`:
```bash
curl https://your-service-url.run.app/health
```

## Troubleshooting

- Check logs: `gcloud run services logs read education-app-server --region us-central1 --limit 50`
- Check service status: `gcloud run services describe education-app-server --region us-central1`
- Verify environment variables are set correctly in Cloud Run console

