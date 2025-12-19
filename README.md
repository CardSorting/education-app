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

2. Create a `.env` file in the root directory with your Gemini API key:
   - Copy `.env.example` to `.env`: `cp .env.example .env`
   - Or create `.env` manually with:
   ```
   GEMINI_API_KEY=your_api_key_here
   ```
   - Get your API key from: https://aistudio.google.com/app/apikey

3. Start the development server:
```bash
npm run dev
```

4. Open your browser to `http://localhost:3000`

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
- Google Gemini AI
- Browser Print API for PDF export (native, no dependencies)

