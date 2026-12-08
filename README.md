# PromptWars Lost & Found

## Problem statement

Lost and found reports rarely describe the same item in exactly the same way. This app compares reports using photos, descriptions, locations, and times, then guides the claimant and finder through ownership verification and return.

## Live URL

- **Public Cloud Run URL:** Pending deployment. Retrieve the URL using the deployment command below.
- **Public Vercel demo:** [PromptWars Lost & Found](https://promptwars-lost-found-ochre.vercel.app/). Select **Run demo case** to try sample verification and handover. Live reporting and admin review require Google Cloud services and are unavailable on this deployment.
- **Local preview:** [http://localhost:8080/](http://localhost:8080/) when the app is running. Use **Run demo case** to try the full sample workflow without a Google Cloud project.

## Requirements and file evidence

| Requirement                                                 | Implementation                                                                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Report a lost or found item                                 | [Report form](web/src/report-form.tsx), [input schema](domain/reports.ts), [photo normalization](services/photos.ts)                |
| Extract structured item facts and store an embedding        | [Gemini intake agent](agents/intake.ts), [Firestore report service](services/reports.ts)                                            |
| Automatically match opposite reports and explain the score  | [Matching agent](agents/matching.ts), [pure scoring](domain/scoring.ts), [Case File](web/src/case-file.tsx)                         |
| Verify ownership and route uncertain cases to manual review | [Verification agent](agents/verification.ts), [state machine](agents/orchestrator.ts), [verification service](services/workflow.ts) |
| Notify both participants and track the return               | [Notifications](web/src/notifications.tsx), [agent timeline](web/src/case-workflow.tsx), [handover code](agents/handover.ts)        |
| Support administrator review                                | [Admin page](web/src/admin.tsx), [protected routes](routes/admin.ts), [decision records](services/admin.ts)                         |
| Demonstrate both roles in one browser                       | [Sample demo API](routes/demo.ts), [demo dialog](web/src/demo.tsx)                                                                  |
| Serve a single Cloud Run container                          | [Dockerfile](Dockerfile), [Express app](server/app.ts), [deployment smoke check](scripts/verify-deployment.ts)                      |

## Architecture

```mermaid
flowchart LR
    Browser["React browser"] --> Auth["Firebase anonymous Auth"]
    Browser -->|"Firebase ID token"| API["Express API and React assets<br/>One Cloud Run service"]
    API --> Flow["Intake, match, verify, and handover"]
    Flow --> Vertex["Vertex AI Gemini"]
    Flow --> Firestore["Firestore"]
    Flow --> Storage["Private Cloud Storage"]
    Run["Cloud Run runtime identity"] --> API
    Secrets["Secret Manager"] --> Run
    API --> Logs["Cloud Logging"]
```

Express validates reports and normalizes any uploaded photo to WebP with a maximum edge of 1,200 pixels. The intake agent extracts structured facts and creates one embedding. Firestore checkpoints the completed AI work to support retries. The matching agent scores up to 100 recent open reports of the opposite type that use the same embedding model. Firestore transactions publish matches and finalize returns.

| Signal          | Weight | Calculation                                                                                                                                                                      |
| --------------- | -----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Item similarity |    50% | Cosine similarity of the photo and description embedding, floored at zero                                                                                                        |
| Location        |    20% | Overlap of normalized location words                                                                                                                                             |
| Time            |    15% | Full credit at the same time, decreasing linearly to zero over seven days when found later; allows a two-hour grace window for rough times before penalising items found earlier |
| Category        |    15% | Full credit for the same specific category                                                                                                                                       |

Cases open at **70%**. Ownership requires two correct answers and rejection of the trap. Two failed attempts or insufficient evidence send the case to manual review. On approval or verification, a six-digit code is shown to the claimant and expires after 24 hours. The finder enters it once to mark both reports returned. In-app notifications come from the case timeline.

## Google services and why

| Service                           | Purpose                                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloud Run                         | Runs Express and serves the built React frontend from one image.                                                                                     |
| Vertex AI Gemini                  | Extracts item facts, embeds photo and text inputs, and selects facts for ownership questions. The model IDs are set in [.env.example](.env.example). |
| Firestore                         | Stores reports, embeddings, cases, verification attempts, quotas, and admin decisions. Transactions protect reservations and code redemption.        |
| Cloud Storage                     | Keeps normalized report photos in a private bucket, separately from case records.                                                                    |
| Firebase Authentication           | Provides anonymous browser sessions. The Firebase Admin SDK checks tokens and revocation on the server.                                              |
| Cloud Logging                     | Collects structured server logs from Cloud Run stdout and stderr.                                                                                    |
| Secret Manager                    | Supplies the handover signing key to the runtime identity.                                                                                           |
| Cloud Build and Artifact Registry | Build and store the image used by Cloud Run. A local Docker installation is optional.                                                                |

## Security

- The API checks participant ownership before accessing case records. Administrator review requires a Firebase admin claim and a server-verified PIN unlock. The queue excludes cases involving the reviewer.
- The claimant-facing response uses fixed question wording and keeps raw clues, expected answers, and found photos on the server. The Firebase Firestore rules deny direct client access. Cloud Storage depends on bucket-level IAM and public access prevention configured during deployment.
- Uploads allow JPEG, PNG, and WebP up to 4 MB and reject animated images or inputs over 24 megapixels. The browser sends photos as bounded multipart uploads, avoiding base64 expansion in the HTTP request. Gemini receives report text and images as data, and the structured response is validated. [Upload middleware](routes/report-upload.ts)
- Sensitive responses are uncached. Rate limits apply per client IP (behind one proxy hop), per account, and per service instance. Handover stores a keyed digest, restricts redemption to the finder, and consumes the code transactionally.
- The API rejects cross-site browser writes. Express and the Vercel deployment restrict styles and scripts to same-origin files. The case response serializers allowlist evidence and timeline values. [API headers](server/app.ts) · [Case serializer](routes/case-response.ts)

## Testing

```sh
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:coverage
npx playwright install chromium
npm run test:e2e
npm run build
```

Vitest and Supertest cover scoring, intake validation, duplicate submissions, authorization, response privacy, attempt limits, handover replay, admin decisions, workflow edge cases, React screen rendering, the sample flow, and the deployment checker. The two-participant integration test submits reports through HTTP and exercises binary upload, intake, matching, verification, and return with mocked Firebase, Vertex AI, Firestore, and Cloud Storage. GitHub Actions runs the coverage thresholds, dependency audit, build, and browser checks on `main`. [Recovery integration test](tests/recovery.test.ts) · [GitHub Actions checks](.github/workflows/checks.yml)

## Accessibility

The UI uses labelled controls, native form and dialog semantics, a keyboard skip link, visible focus, “Not present” checkboxes on verification questions, field-linked validation errors, and non-overlapping live regions for workflow updates. User-initiated verification and handover transitions move focus to the new step heading. The radar is decorative and its stage information is available in text. Playwright and axe check the report form at 320 px, keyboard verification and handover, error linking, manual review escalation, focus restoration when the demo closes, and the locked admin screen. [Browser accessibility checks](e2e/accessibility.spec.ts)

## Setup

Use Node.js 24 and run the following from the project directory.

```sh
npm ci
npm run build
npm start
```

Open [the local preview](http://localhost:8080/) and choose **Run demo case**. Start as the claimant, then switch to the finder to enter the code. For hot reload, run `npm run dev:server` and `npm run dev:web` in separate terminals and open [the Vite preview](http://localhost:5173/).

To submit real reports locally, provision the services below, copy [.env.example](.env.example) to an untracked `.env`, and fill in the project and Firebase settings. Use `gcloud auth application-default login` for local Cloud SDK calls, with permissions for Vertex AI, Firestore, Storage, and Firebase Auth reads. Generate a local handover key with `openssl rand -hex 32`. Live reporting stays disabled until the cloud settings and handover key are present.

While the app is running, verify the built page and the sample workflow.

```sh
npm run verify:deployment -- http://localhost:8080
```

## Deployment

The Vercel demo uses [vercel.json](vercel.json) to serve the built frontend and route API calls to [api/app.ts](api/app.ts). The Vercel project sets `NODE_OPTIONS=--experimental-require-module` for Firebase Admin compatibility. Sample sessions live in the function instance and may reset when Vercel replaces it. The hackathon submission requires the Cloud Run deployment below. [Vercel Node.js configuration](<https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration#experimental-node.js-require()-of-es-module>)

Open [Google Cloud Shell](https://shell.cloud.google.com/) in your browser. After publishing the source, clone it in Cloud Shell and run steps 1–6 from that directory. You can also upload the project source to Cloud Shell if you have the files locally. Cloud Build reads the Dockerfile and builds the image remotely. Cloud Shell already has `gcloud` and can run the Firebase CLI commands below through `npx`. [Deploy from source](https://docs.cloud.google.com/run/docs/deploying-source-code)

```sh
git clone --branch main --single-branch https://github.com/YOUR-OWNER/YOUR-REPO.git
cd YOUR-REPO
```

### 1. Select a Google Cloud project and enable APIs

Run the following blocks in order from the repository root in the same Bash or Zsh session. Use a dedicated, billing-enabled Google Cloud project and an account authorized to enable services, provision resources, manage IAM, and make Cloud Run public. Install the current `gcloud` CLI and `jq`, or use Cloud Shell. If Firebase asks you to accept its terms, open the Firebase console with the same account. [Firebase project setup](https://firebase.google.com/docs/projects/use-firebase-with-existing-cloud-project)

```sh
# Skip this login command when using Cloud Shell's built-in credentials.
gcloud auth login

PROJECT_ID='replace-with-your-project-id'
REGION='us-central1'
SERVICE='promptwars-lost-found'
BUCKET="${PROJECT_ID}-promptwars-items"
FIRESTORE_DATABASE_ID='(default)'

gcloud billing projects describe "$PROJECT_ID" --format='value(billingEnabled)'

gcloud services enable \
  aiplatform.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  firebase.googleapis.com \
  firebaserules.googleapis.com \
  firestore.googleapis.com \
  iam.googleapis.com \
  identitytoolkit.googleapis.com \
  logging.googleapis.com \
  run.googleapis.com \
  secretmanager.googleapis.com \
  securetoken.googleapis.com \
  storage.googleapis.com \
  --project="$PROJECT_ID"
```

### 2. Create Firestore and a private Storage bucket

Run the database and bucket creation commands once. Skip creation for resources already provisioned for this app. The database location is fixed at creation. If the project already has the default database, use `gcloud firestore databases describe --database='(default)' --project="$PROJECT_ID"` to verify that it is in Native mode. [Firestore database locations](https://docs.cloud.google.com/firestore/native/docs/manage-databases) [Cloud Storage bucket creation](https://docs.cloud.google.com/storage/docs/creating-buckets)

```sh
gcloud firestore databases create \
  --project="$PROJECT_ID" --database="$FIRESTORE_DATABASE_ID" \
  --location="$REGION" --type=firestore-native --edition=standard

gcloud storage buckets create "gs://$BUCKET" \
  --project="$PROJECT_ID" --location="$REGION" \
  --uniform-bucket-level-access --public-access-prevention

gcloud storage buckets describe "gs://$BUCKET" --project="$PROJECT_ID"
gcloud storage buckets get-iam-policy "gs://$BUCKET" --project="$PROJECT_ID"
```

### 3. Set up Firebase anonymous Auth and publish Firestore rules

The Firebase CLI provisions a web app when this project has no registered Firebase apps. The Firestore rules block browser access so Express can enforce authorization and use its own IAM identity for data access. Use a fresh project for these rules. [Firebase Auth CLI setup](https://firebase.google.com/docs/auth/configure-providers-cli) [Firestore rules and IAM](https://docs.cloud.google.com/firestore/native/docs/security/get-started)

```sh
npx --yes firebase-tools@latest login --no-localhost
npx --yes firebase-tools@latest projects:addfirebase "$PROJECT_ID"
npx --yes firebase-tools@latest deploy --only auth,firestore:rules,firestore:indexes --project "$PROJECT_ID"

FIREBASE_APP_ID="$(npx --yes firebase-tools@latest apps:list WEB --project "$PROJECT_ID" --json \
  | jq -er '.result[0].appId')"

FIREBASE_CONFIG="$(curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID/webApps/$FIREBASE_APP_ID/config")"
FIREBASE_WEB_API_KEY="$(jq -er '.apiKey' <<< "$FIREBASE_CONFIG")"
FIREBASE_AUTH_DOMAIN="$(jq -er '.authDomain' <<< "$FIREBASE_CONFIG")"

curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "x-goog-user-project: $PROJECT_ID" \
  "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT_ID/config" \
  | jq -e '.signIn.anonymous.enabled == true'
```

If Firebase is already attached, skip `projects:addfirebase`. If more than one web app is registered, run `apps:list WEB` without `--json` and assign the intended App ID explicitly. [Firebase web app configuration API](https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects.webApps/getConfig)

### 4. Create the build and runtime identities

The build identity can build and publish the image. The runtime identity can invoke Vertex AI, read and write Firestore documents, check Firebase ID token revocation, and manage objects in the private uploads bucket. Cloud Run captures structured stdout and stderr in Cloud Logging automatically. [Cloud Run build identity](https://docs.cloud.google.com/run/docs/configuring/services/build-service-account) [Cloud Run logging](https://docs.cloud.google.com/run/docs/logging)

```sh
RUNTIME_SA="promptwars-runtime@$PROJECT_ID.iam.gserviceaccount.com"
BUILD_SA="promptwars-build@$PROJECT_ID.iam.gserviceaccount.com"
DEPLOYER="$(gcloud auth list --filter=status:ACTIVE --format='value(account)')"

gcloud iam service-accounts create promptwars-runtime --project="$PROJECT_ID"
gcloud iam service-accounts create promptwars-build --project="$PROJECT_ID"

for role in roles/aiplatform.user roles/datastore.user roles/firebaseauth.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$RUNTIME_SA" --role="$role" --condition=None
done

gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/storage.objectUser

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$BUILD_SA" --role=roles/run.builder --condition=None

for service_account in "$RUNTIME_SA" "$BUILD_SA"; do
  gcloud iam service-accounts add-iam-policy-binding "$service_account" \
    --project="$PROJECT_ID" --member="user:$DEPLOYER" --role=roles/iam.serviceAccountUser
done
```

A project owner can deploy directly after these bindings. To delegate deployment to a user without equivalent project permissions, grant these roles to that user's `DEPLOYER` address and grant them Service Account User on both identities as above. `roles/run.admin` covers the permissions needed to make the service public. [Source deployment permissions](https://docs.cloud.google.com/run/docs/deploying-source-code) [Public Cloud Run access](https://docs.cloud.google.com/run/docs/securing/managing-access)

```sh
for role in roles/run.sourceDeveloper roles/serviceusage.serviceUsageConsumer roles/run.admin; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="user:$DEPLOYER" --role="$role" --condition=None
done
```

### 5. Check Vertex AI model access

Google lists Gemini 3.8 Flash and Gemini Embedding 2 as generally available on the global endpoint as of December 8, 2026. These commands read their IDs from `.env.example` and confirm that the project and signed-in operator can call both models. [Gemini 3.8 Flash](https://docs.cloud.google.com/gemini/platform/models/gemini/3-8-flash) [Gemini Embedding 2](https://docs.cloud.google.com/gemini/platform/models/gemini/embedding-2) [Vertex AI global endpoint](https://docs.cloud.google.com/gemini/platform/resources/locations)

```sh
GOOGLE_CLOUD_LOCATION="$(sed -n 's/^GOOGLE_CLOUD_LOCATION=//p' .env.example)"
GEMINI_GENERATION_MODEL="$(sed -n 's/^GEMINI_GENERATION_MODEL=//p' .env.example)"
GEMINI_EMBEDDING_MODEL="$(sed -n 's/^GEMINI_EMBEDDING_MODEL=//p' .env.example)"
VERTEX_MODELS="https://aiplatform.googleapis.com/v1/projects/$PROJECT_ID/locations/$GOOGLE_CLOUD_LOCATION/publishers/google/models"

curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H 'Content-Type: application/json' \
  -d '{"contents":[{"role":"user","parts":[{"text":"Reply OK."}]}]}' \
  "$VERTEX_MODELS/$GEMINI_GENERATION_MODEL:generateContent" \
  | jq -er '.candidates[0].content.parts[] | select(.thought != true) | .text'

curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H 'Content-Type: application/json' \
  -d '{"content":{"parts":[{"text":"Blue umbrella"}]}}' \
  "$VERTEX_MODELS/$GEMINI_EMBEDDING_MODEL:embedContent" \
  | jq -e '.embedding.values | length | select(. > 0)'
```

### 6. Deploy one public Cloud Run service

Cloud Build uses the repository Dockerfile. Cloud Run supplies `PORT` and provides Application Default Credentials through the runtime service account. The first source deployment may prompt you to create the regional Artifact Registry repository. [Deploy from source](https://docs.cloud.google.com/run/docs/deploying-source-code)

Create the handover signing secret and administrator PIN secret once, then grant only the runtime identity access. Keep the handover secret version while any issued codes are still valid. Enter a private, random 8- to 12-digit administrator PIN when prompted. [Cloud Run secrets](https://docs.cloud.google.com/run/docs/configuring/services/secrets)

```sh
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create promptwars-handover \
  --project="$PROJECT_ID" --replication-policy=automatic --data-file=-

gcloud secrets add-iam-policy-binding promptwars-handover --project="$PROJECT_ID" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/secretmanager.secretAccessor

printf 'Administrator PIN (8 to 12 digits): '
read -rs PROMPTWARS_ADMIN_PIN
printf '\n'
printf '%s' "$PROMPTWARS_ADMIN_PIN" | gcloud secrets create promptwars-admin-pin \
  --project="$PROJECT_ID" --replication-policy=automatic --data-file=-
unset PROMPTWARS_ADMIN_PIN

gcloud secrets add-iam-policy-binding promptwars-admin-pin --project="$PROJECT_ID" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/secretmanager.secretAccessor
```

```sh
gcloud run deploy "$SERVICE" \
  --project="$PROJECT_ID" --region="$REGION" --source=. \
  --service-account="$RUNTIME_SA" \
  --build-service-account="projects/$PROJECT_ID/serviceAccounts/$BUILD_SA" \
  --update-secrets="HANDOVER_SECRET=promptwars-handover:1,ADMIN_REVIEW_PIN=promptwars-admin-pin:1" \
  --ingress=all --no-invoker-iam-check --session-affinity \
  --set-env-vars="GOOGLE_CLOUD_PROJECT=$PROJECT_ID,GOOGLE_CLOUD_LOCATION=$GOOGLE_CLOUD_LOCATION,GEMINI_GENERATION_MODEL=$GEMINI_GENERATION_MODEL,GEMINI_EMBEDDING_MODEL=$GEMINI_EMBEDDING_MODEL,FIRESTORE_DATABASE_ID=$FIRESTORE_DATABASE_ID,STORAGE_BUCKET=$BUCKET,FIREBASE_APP_ID=$FIREBASE_APP_ID,FIREBASE_WEB_API_KEY=$FIREBASE_WEB_API_KEY,FIREBASE_AUTH_DOMAIN=$FIREBASE_AUTH_DOMAIN"

SERVICE_URL="$(gcloud run services describe "$SERVICE" \
  --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)')"

npm ci
npm run verify:deployment -- "$SERVICE_URL" --live
gcloud run services logs read "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --limit=10
```

The live smoke check creates and deletes a temporary Firebase anonymous user. It checks the public app, sample case, authenticated Firestore-backed case list, and rejection of ordinary users at the admin API. It does not post real reports or test the production photo upload. Before submission, use two separate browser profiles to file representative lost and found test reports and verify real Gemini intake, a private photo write, case matching, and handover in the target project.

## Publish the GitHub submission

With the GitHub CLI authenticated, run these commands from the project directory. Review the staged files before committing. Publish only `main` and keep the repository under 10 MB. [GitHub CLI repository creation](https://cli.github.com/manual/gh_repo_create)

```sh
GITHUB_REPO='replace-with-your-owner/promptwars-lost-found'
git init -b main
git add -- .
git diff --cached --stat
git commit -m "Initialize PromptWars Lost & Found"
git count-objects -vH
gh repo create "$GITHUB_REPO" --public --source=. --push
gh repo edit "$GITHUB_REPO" --default-branch main
test "$(git ls-remote --heads origin | cut -f2)" = refs/heads/main
```

## Administrator access

Open `/admin` and select **Get administrator setup ID** to get the reviewer's Firebase UID. From an account with Firebase Authentication Admin access and Application Default Credentials, grant the custom claim to that UID. Use a separate browser profile for an administrator who also files reports. For local use, set `ADMIN_REVIEW_PIN` in the untracked `.env` file and restart the server.

```sh
ADMIN_UID='paste-the-reviewer-uid'
node --input-type=module - "$PROJECT_ID" "$ADMIN_UID" grant <<'JS'
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const [projectId, uid, action] = process.argv.slice(2);
if (!projectId || !uid || !['grant', 'revoke'].includes(action)) {
  throw new Error('Provide a project ID, Firebase UID and grant or revoke.');
}

const auth = getAuth(initializeApp({ projectId }));
const { customClaims } = await auth.getUser(uid);
const claims = { ...customClaims };
if (action === 'grant') claims.admin = true;
else delete claims.admin;
await auth.setCustomUserClaims(uid, claims);
if (action === 'revoke') await auth.revokeRefreshTokens(uid);
JS
```

After a grant, enter the PIN and select **Unlock Admin review**. Unlocking refreshes the Firebase ID token and grants 15 minutes of access in the current page. Opening the page again requires the PIN. The queue excludes cases involving the current administrator. Decisions require a reason and are recorded in Firestore. Change the final argument to `revoke` to remove access and revoke the reviewer's existing sessions. [Firebase custom claims](https://firebase.google.com/docs/auth/admin/custom-claims)

## Limitations

- No public Cloud Run URL has been verified for this checkout. The built app and sample workflow run locally. Real submissions require the Google Cloud and Firebase resources in the deployment guide.
- Matching is limited to the latest 100 eligible opposite reports, and location scoring uses words in the reported location. Two descriptions of the same place can therefore score differently.
- The sample case uses fixed data and temporary server memory. A restart or request routed to a different Cloud Run instance can end that sample session.
- Real report sessions follow the Firebase anonymous browser identity. Notifications are in-app and refresh with case data. Administrators handle cases without enough private evidence for automated verification.
