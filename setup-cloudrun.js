#!/usr/bin/env node

/**
 * Cloud Run Programmatic Setup Script (Node.js version)
 * Sets up everything needed for Cloud Run deployment
 * 
 * Usage:
 *   node setup-cloudrun.js [options]
 * 
 * Options:
 *   --project-id <id>     GCP Project ID (required)
 *   --region <region>     Deployment region (default: us-central1)
 *   --replicate-token <token>  Replicate API token
 *   --api-key <key>       Google AI API key
 *   --skip-build          Skip Docker build/push
 *   --skip-secrets        Skip secrets setup
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Parse command line arguments
const args = process.argv.slice(2);
const config = {
  projectId: null,
  region: 'us-central1',
  replicateToken: null,
  apiKey: null,
  skipBuild: false,
  skipSecrets: false,
};

for (let i = 0; i < args.length; i++) {
  switch (args[i]) {
    case '--project-id':
      config.projectId = args[++i];
      break;
    case '--region':
      config.region = args[++i];
      break;
    case '--replicate-token':
      config.replicateToken = args[++i];
      break;
    case '--api-key':
      config.apiKey = args[++i];
      break;
    case '--skip-build':
      config.skipBuild = true;
      break;
    case '--skip-secrets':
      config.skipSecrets = true;
      break;
    case '--help':
    case '-h':
      console.log(`
Cloud Run Setup Script

Usage:
  node setup-cloudrun.js --project-id <PROJECT_ID> [options]

Options:
  --project-id <id>        GCP Project ID (required)
  --region <region>        Deployment region (default: us-central1)
  --replicate-token <token> Replicate API token
  --api-key <key>          Google AI API key
  --skip-build             Skip Docker build/push
  --skip-secrets           Skip secrets setup
  --help, -h               Show this help message

Examples:
  # Full setup with secrets
  node setup-cloudrun.js --project-id my-project --replicate-token token123 --api-key key456

  # Setup without secrets (set via env vars later)
  node setup-cloudrun.js --project-id my-project --skip-secrets

  # Setup without building (if image already exists)
  node setup-cloudrun.js --project-id my-project --skip-build
      `);
      process.exit(0);
  }
}

// Get project ID from gcloud if not provided
if (!config.projectId) {
  try {
    config.projectId = execSync('gcloud config get-value project', { encoding: 'utf8' }).trim();
  } catch (e) {
    console.error('Error: PROJECT_ID not provided and no default project set.');
    console.error('Usage: node setup-cloudrun.js --project-id <PROJECT_ID>');
    console.error('Or set default: gcloud config set project YOUR_PROJECT_ID');
    process.exit(1);
  }
}

const SERVICE_NAME = 'education-app-server';
const IMAGE_NAME = `gcr.io/${config.projectId}/${SERVICE_NAME}`;

// Helper functions
function exec(command, options = {}) {
  try {
    return execSync(command, { 
      encoding: 'utf8', 
      stdio: 'inherit',
      ...options 
    });
  } catch (e) {
    console.error(`Error executing: ${command}`);
    throw e;
  }
}

function execSilent(command) {
  try {
    return execSync(command, { encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    return null;
  }
}

function step(number, total, message) {
  console.log(`\n[${number}/${total}] ${message}`);
}

function success(message) {
  console.log(`✓ ${message}`);
}

function error(message) {
  console.error(`✗ ${message}`);
}

// Main setup
async function setup() {
  console.log(`\n🚀 Setting up Cloud Run deployment`);
  console.log(`   Project: ${config.projectId}`);
  console.log(`   Region: ${config.region}`);
  console.log(`   Service: ${SERVICE_NAME}\n`);

  // Step 1: Set project
  step(1, 8, 'Setting GCP project...');
  exec(`gcloud config set project ${config.projectId}`);
  success('Project set');

  // Step 2: Enable APIs
  step(2, 8, 'Enabling required APIs...');
  const apis = [
    'cloudbuild.googleapis.com',
    'run.googleapis.com',
    'containerregistry.googleapis.com',
    'secretmanager.googleapis.com',
    'cloudresourcemanager.googleapis.com',
  ];
  
  apis.forEach(api => {
    console.log(`  Enabling ${api}...`);
    execSilent(`gcloud services enable ${api} --project=${config.projectId}`);
  });
  success('APIs enabled');
  
  console.log('  Waiting for APIs to propagate...');
  await new Promise(resolve => setTimeout(resolve, 10000));

  // Step 3: Setup secrets
  if (!config.skipSecrets && (config.replicateToken || config.apiKey)) {
    step(3, 8, 'Setting up secrets in Secret Manager...');
    
    if (config.replicateToken) {
      console.log('  Creating REPLICATE_API_TOKEN secret...');
      const exists = execSilent(`gcloud secrets describe replicate-api-token --project=${config.projectId}`);
      if (exists) {
        exec(`echo -n "${config.replicateToken}" | gcloud secrets versions add replicate-api-token --data-file=- --project=${config.projectId}`);
        success('Updated existing secret');
      } else {
        exec(`echo -n "${config.replicateToken}" | gcloud secrets create replicate-api-token --data-file=- --project=${config.projectId}`);
        success('Created new secret');
      }
    }
    
    if (config.apiKey) {
      console.log('  Creating API_KEY secret...');
      const exists = execSilent(`gcloud secrets describe api-key --project=${config.projectId}`);
      if (exists) {
        exec(`echo -n "${config.apiKey}" | gcloud secrets versions add api-key --data-file=- --project=${config.projectId}`);
        success('Updated existing secret');
      } else {
        exec(`echo -n "${config.apiKey}" | gcloud secrets create api-key --data-file=- --project=${config.projectId}`);
        success('Created new secret');
      }
    }
    
    // Grant service account access
    const projectNumber = execSync(`gcloud projects describe ${config.projectId} --format="value(projectNumber)"`, { encoding: 'utf8' }).trim();
    const serviceAccount = `${projectNumber}-compute@developer.gserviceaccount.com`;
    
    console.log('  Granting service account access to secrets...');
    if (config.replicateToken) {
      execSilent(`gcloud secrets add-iam-policy-binding replicate-api-token --member="serviceAccount:${serviceAccount}" --role="roles/secretmanager.secretAccessor" --project=${config.projectId}`);
    }
    if (config.apiKey) {
      execSilent(`gcloud secrets add-iam-policy-binding api-key --member="serviceAccount:${serviceAccount}" --role="roles/secretmanager.secretAccessor" --project=${config.projectId}`);
    }
    
    success('Secrets configured');
  } else {
    step(3, 8, 'Skipping secrets setup');
    console.log('  You can set them later or use --set-env-vars during deployment');
  }

  // Step 4: Build Docker image
  if (!config.skipBuild) {
    step(4, 8, 'Building Docker image...');
    exec(`docker build -t ${IMAGE_NAME}:latest .`);
    success('Image built');

    // Step 5: Push image
    step(5, 8, 'Pushing image to Container Registry...');
    exec(`docker push ${IMAGE_NAME}:latest`);
    success('Image pushed');
  } else {
    step(4, 8, 'Skipping Docker build');
    step(5, 8, 'Skipping Docker push');
  }

  // Step 6: Deploy to Cloud Run
  step(6, 8, 'Deploying to Cloud Run...');
  
  let deployCmd = `gcloud run deploy ${SERVICE_NAME} \\
    --image ${IMAGE_NAME}:latest \\
    --region ${config.region} \\
    --platform managed \\
    --allow-unauthenticated \\
    --port 8080 \\
    --memory 512Mi \\
    --cpu 1 \\
    --timeout 540 \\
    --max-instances 10 \\
    --min-instances 0 \\
    --set-env-vars PORT=8080`;

  // Add secrets if they exist
  if (!config.skipSecrets) {
    const replicateExists = execSilent(`gcloud secrets describe replicate-api-token --project=${config.projectId}`);
    if (replicateExists) {
      deployCmd += ` --set-secrets REPLICATE_API_TOKEN=replicate-api-token:latest`;
    }
    
    const apiKeyExists = execSilent(`gcloud secrets describe api-key --project=${config.projectId}`);
    if (apiKeyExists) {
      deployCmd += ` --set-secrets API_KEY=api-key:latest`;
    }
  }
  
  exec(deployCmd);
  success('Service deployed');

  // Step 7: Get service URL
  step(7, 8, 'Retrieving service URL...');
  const serviceUrl = execSync(
    `gcloud run services describe ${SERVICE_NAME} --region=${config.region} --project=${config.projectId} --format='value(status.url)'`,
    { encoding: 'utf8' }
  ).trim();
  
  if (serviceUrl) {
    success(`Service URL: ${serviceUrl}`);
  } else {
    error('Could not retrieve service URL');
  }

  // Step 8: Test health endpoint
  step(8, 8, 'Testing health endpoint...');
  if (serviceUrl) {
    console.log('  Waiting for service to be ready...');
    await new Promise(resolve => setTimeout(resolve, 5000));
    
    try {
      execSync(`curl -f -s ${serviceUrl}/health`, { stdio: 'pipe' });
      success('Health check passed');
    } catch (e) {
      console.log('  ⚠ Health check failed (service may still be starting)');
    }
  } else {
    console.log('  ⚠ Skipping health check (no service URL)');
  }

  // Summary
  console.log('\n' + '='.repeat(40));
  console.log('✅ Setup Complete!');
  console.log('='.repeat(40));
  console.log('\nService Details:');
  console.log(`  Name: ${SERVICE_NAME}`);
  console.log(`  Region: ${config.region}`);
  console.log(`  Project: ${config.projectId}`);
  if (serviceUrl) {
    console.log(`  URL: ${serviceUrl}`);
    console.log('\nNext Steps:');
    console.log(`  1. Update your client VITE_API_BASE_URL:`);
    console.log(`     export VITE_API_BASE_URL=${serviceUrl}`);
    console.log(`\n  2. Test the API:`);
    console.log(`     curl ${serviceUrl}/health`);
    console.log(`\n  3. View logs:`);
    console.log(`     gcloud run services logs read ${SERVICE_NAME} --region ${config.region}`);
  }
  console.log('');
}

// Run setup
setup().catch(err => {
  console.error('\n❌ Setup failed:', err.message);
  process.exit(1);
});

