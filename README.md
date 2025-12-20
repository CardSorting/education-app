# Academic Producer

A standalone application for generating comprehensive educational curriculum materials with AI-powered content creation.

## Features

- **Curriculum Design**: Create structured academic courses with customizable chapters and modules
- **Multiple Pedagogical Styles**: Choose from Textbook, Socratic Dialogue, Case Study, Lab Manual, or Visual Guide styles
- **AI-Powered Content Generation**: Transform source material into formatted educational content
- **Visual Asset Generation**: Automatically generate academic diagrams and illustrations
- **PDF Export**: Export completed courses as professional PDF documents

## Setup

1. Install dependencies:
```bash
npm install
```

2. Create a `.env` file in the root directory with your API keys:
   - Copy `.env.example` to `.env`: `cp .env.example .env`
   - Or create `.env` manually with:
   ```
   GEMINI_API_KEY=your_gemini_api_key_here
   REPLICATE_API_TOKEN=your_replicate_api_token_here
   ```
   - Get your Gemini API key from: https://aistudio.google.com/app/apikey
   - Get your Replicate API token from: https://replicate.com/account/api-tokens

3. Start the development servers:
   - **Option 1**: Run both frontend and backend together:
   ```bash
   npm run dev:all
   ```
   - **Option 2**: Run them separately (in two terminals):
   ```bash
   # Terminal 1: Backend server
   npm run dev:server
   
   # Terminal 2: Frontend
   npm run dev
   ```

4. Open your browser to `http://localhost:3000`
   - The backend API server runs on `http://localhost:3001`

## Usage

1. **Curriculum**: Enter course title, subject, difficulty level, and source material
2. **Pedagogy**: Select a teaching style that best fits your subject
3. **Materials**: Optionally upload reference images or diagrams
4. **Publisher**: Review and generate content for each chapter section, then export as PDF

## Technologies

- React 19
- TypeScript
- Vite
- Tailwind CSS
- Google Gemini AI (for content generation)
- Replicate FLUX.2 [max] (for image generation via backend proxy)
- Express.js (backend API server)
- Browser Print API for PDF export (native, no dependencies)

