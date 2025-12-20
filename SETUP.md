# Cloud Run Programmatic Setup

This guide explains how to programmatically set up and deploy the education-app server to Google Cloud Run.

## Quick Start

### Option 1: Node.js Script (Recommended)

```bash
# Full setup with secrets
npm run setup:cloudrun -- --project-id YOUR_PROJECT_ID \
  --replicate-token YOUR_TOKEN \
  --api-key YOUR_KEY

# Or use the script directly
node setup-cloudrun.js --project-id YOUR_PROJECT_ID \
  --replicate-token YOUR_TOKEN \
  --api-key YOUR_KEY
```

### Option 2: Bash Script

```bash
# Full setup with secrets
./setup-cloudrun.sh YOUR_PROJECT_ID us-central1 YOUR_REPLICATE_TOKEN YOUR_API_KEY

# Setup without secrets (set via Cloud Run console later)
./setup-cloudrun.sh YOUR_PROJECT_ID
```

### Option 3: Python Script

```bash
python3 setup-cloudrun.py --project-id YOUR_PROJECT_ID \
  --replicate-token YOUR_TOKEN \
  --api-key YOUR_KEY
```

## What the Scripts Do

The setup scripts automatically:

1. ✅ **Set GCP Project** - Configures the active project
2. ✅ **Enable APIs** - Enables all required Google Cloud APIs:
   - Cloud Build API
   - Cloud Run API
   - Container Registry API
   - Secret Manager API
   - Cloud Resource Manager API
3. ✅ **Create Secrets** - Sets up Secret Manager with your API tokens
4. ✅ **Grant Permissions** - Gives Cloud Run service account access to secrets
5. ✅ **Build Docker Image** - Builds the container image
6. ✅ **Push to Registry** - Pushes image to Google Container Registry
7. ✅ **Deploy to Cloud Run** - Deploys the service with proper configuration
8. ✅ **Test Deployment** - Verifies the health endpoint

## Prerequisites

1. **Google Cloud SDK** installed and authenticated:
   ```bash
   gcloud auth login
   gcloud auth application-default login
   ```

2. **Docker** installed and running (for building images)

3. **Node.js** (for Node.js script) or **Python 3** (for Python script)

## Detailed Usage

### Node.js Script

```bash
node setup-cloudrun.js [options]

Options:
  --project-id <id>        GCP Project ID (required)
  --region <region>        Deployment region (default: us-central1)
  --replicate-token <token> Replicate API token
  --api-key <key>         Google AI API key
  --skip-build             Skip Docker build/push
  --skip-secrets           Skip secrets setup
  --help, -h               Show help message
```

**Examples:**

```bash
# Full setup
node setup-cloudrun.js \
  --project-id my-education-app \
  --region us-central1 \
  --replicate-token r8_xxxxxxxxxxxx \
  --api-key AIzaSyxxxxxxxxxxxx

# Setup without secrets (set manually later)
node setup-cloudrun.js \
  --project-id my-education-app \
  --skip-secrets

# Skip Docker build (if image already exists)
node setup-cloudrun.js \
  --project-id my-education-app \
  --skip-build
```

### Bash Script

```bash
./setup-cloudrun.sh [PROJECT_ID] [REGION] [REPLICATE_TOKEN] [API_KEY]
```

**Examples:**

```bash
# Full setup with all parameters
./setup-cloudrun.sh my-education-app us-central1 r8_xxx AIzaSy_xxx

# Minimal setup (project ID only)
./setup-cloudrun.sh my-education-app

# With custom region
./setup-cloudrun.sh my-education-app europe-west1 r8_xxx AIzaSy_xxx
```

## Manual Steps (Alternative)

If you prefer to set up manually or the scripts don't work:

### 1. Enable APIs

```bash
gcloud services enable cloudbuild.googleapis.com
gcloud services enable run.googleapis.com
gcloud services enable containerregistry.googleapis.com
gcloud services enable secretmanager.googleapis.com
```

### 2. Create Secrets

```bash
# Create Replicate token secret
echo -n "your-replicate-token" | \
  gcloud secrets create replicate-api-token --data-file=-

# Create API key secret
echo -n "your-api-key" | \
  gcloud secrets create api-key --data-file=-
```

### 3. Grant Permissions

```bash
PROJECT_NUMBER=$(gcloud projects describe YOUR_PROJECT_ID --format="value(projectNumber)")
SERVICE_ACCOUNT="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

gcloud secrets add-iam-policy-binding replicate-api-token \
  --member="serviceAccount:${SERVICE_ACCOUNT}" \
  --role="roles/secretmanager.secretAccessor"

gcloud secrets add-iam-policy-binding api-key \
  --member="serviceAccount:${SERVICE_ACCOUNT}" \
  --role="roles/secretmanager.secretAccessor"
```

### 4. Build and Deploy

```bash
# Build image
docker build -t gcr.io/YOUR_PROJECT_ID/education-app-server .

# Push image
docker push gcr.io/YOUR_PROJECT_ID/education-app-server

# Deploy
gcloud run deploy education-app-server \
  --image gcr.io/YOUR_PROJECT_ID/education-app-server \
  --region us-central1 \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 512Mi \
  --timeout 540 \
  --set-secrets REPLICATE_API_TOKEN=replicate-api-token:latest,API_KEY=api-key:latest
```

## After Deployment

1. **Get Service URL:**
   ```bash
   gcloud run services describe education-app-server \
     --region us-central1 \
     --format='value(status.url)'
   ```

2. **Update Client Configuration:**
   ```bash
   export VITE_API_BASE_URL=https://your-service-url.run.app
   ```

3. **Test Health Endpoint:**
   ```bash
   curl https://your-service-url.run.app/health
   ```

4. **View Logs:**
   ```bash
   gcloud run services logs read education-app-server --region us-central1
   ```

## Troubleshooting

### "Permission denied" errors
- Ensure you're authenticated: `gcloud auth login`
- Check you have the necessary IAM roles:
  - Cloud Run Admin
  - Service Account User
  - Secret Manager Admin

### "API not enabled" errors
- The script should enable APIs automatically
- Manually enable: `gcloud services enable <api-name>`

### Docker build fails
- Ensure Docker is running: `docker ps`
- Check Dockerfile syntax
- Verify all dependencies are in package.json

### Secrets not accessible
- Verify service account has Secret Manager Secret Accessor role
- Check secret names match exactly
- Ensure secrets exist: `gcloud secrets list`

### Service won't start
- Check logs: `gcloud run services logs read education-app-server`
- Verify environment variables are set
- Ensure PORT is set to 8080

## Configuration Options

The deployment uses these defaults (can be changed in scripts):

- **Memory:** 512Mi
- **CPU:** 1
- **Timeout:** 540 seconds (9 minutes)
- **Max Instances:** 10
- **Min Instances:** 0
- **Port:** 8080
- **Region:** us-central1

To customize, edit the deployment command in the scripts or use `gcloud run services update`.

## Updating the Service

After making code changes:

```bash
# Rebuild and redeploy
./setup-cloudrun.sh YOUR_PROJECT_ID

# Or just rebuild image and update
docker build -t gcr.io/YOUR_PROJECT_ID/education-app-server .
docker push gcr.io/YOUR_PROJECT_ID/education-app-server
gcloud run deploy education-app-server \
  --image gcr.io/YOUR_PROJECT_ID/education-app-server \
  --region us-central1
```

## Cost Considerations

- Cloud Run charges per request and compute time
- Free tier: 2 million requests/month, 360,000 GB-seconds
- Estimated cost: ~$0.40 per million requests
- Image generation requests can take 30-60 seconds each

Monitor usage in Cloud Console > Cloud Run > education-app-server

