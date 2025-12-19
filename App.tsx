import React from 'react';
import { EducationGenerator } from './components/EducationGenerator';

export default function App() {
  return (
    <div className="min-h-screen font-sans text-gray-900 bg-gray-50/50">
      <main className="max-w-7xl mx-auto px-6 py-8">
        <EducationGenerator />
      </main>
    </div>
  );
}

