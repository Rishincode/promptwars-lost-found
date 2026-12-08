# PromptWars Hackathon Rules

PROBLEM: Develop an AI-powered Lost & Found platform that matches lost and found items using images, descriptions, timestamps and locations. It must autonomously identify potential matches, verify ownership through relevant questions, notify users and facilitate item recovery through an agentic workflow.

SUBMISSION RULES: public GitHub repo; only one branch (main), never create others; repo under 10 MB; no node_modules, datasets, binaries, build output or secrets committed; deploy on Google Cloud Run, publicly accessible.

AI SCORING (all matter): Code Quality, Security, Efficiency, Testing, Accessibility, Problem Alignment, Google Services.

STACK: TypeScript, Express, React + Vite, one Cloud Run service; Gemini on Vertex AI using the service account; Firestore; Cloud Storage; Firebase anonymous Auth; Cloud Logging.
