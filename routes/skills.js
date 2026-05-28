const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { parseSkillFile, listSkills } = require('../utils/skillParser');
const { OpenAI } = require('openai');

const SKILLS_DIR = path.join(__dirname, '../../skills');

// Helper to determine active API type and key
function getApiKeyInfo(req) {
  const authHeader = req.headers['authorization'];
  let apiKey = process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const clientKey = authHeader.substring(7).trim();
    if (clientKey && clientKey !== 'undefined' && clientKey !== 'null' && !clientKey.startsWith('demo')) {
      apiKey = clientKey;
    }
  }

  // If OpenAI key is set to default 'demo', check if a Gemini key exists to override it
  if (apiKey === 'demo' && (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)) {
    apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  }

  if (!apiKey || apiKey.startsWith('YOUR_') || apiKey === 'demo') {
    return null; // Signals fallback to Mock/Demo Mode
  }

  const isGemini = apiKey.startsWith('AIzaSy');

  return {
    apiKey,
    isGemini
  };
}

// GET /api/skills - List all skills
router.get('/', (req, res) => {
  try {
    const list = listSkills(SKILLS_DIR);
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve skills list', details: error.message });
  }
});

// POST /api/skills/:skillName - Execute a skill
router.post('/:skillName', async (req, res) => {
  const { skillName } = req.params;
  const inputs = req.body;
  
  console.log(`Executing skill [${skillName}] with inputs:`, Object.keys(inputs));

  const skillFilePath = path.join(SKILLS_DIR, skillName, 'SKILL.md');
  if (!fs.existsSync(skillFilePath)) {
    return res.status(404).json({ error: `Skill [${skillName}] not found.` });
  }

  let skillData;
  try {
    skillData = parseSkillFile(skillFilePath);
  } catch (e) {
    return res.status(500).json({ error: 'Failed to parse skill rules', details: e.message });
  }

  const keyInfo = getApiKeyInfo(req);

  // If no API client key is configured, use the intelligent Mock/Demo Mode
  if (!keyInfo) {
    console.log(`API Key not set or demo mode. Executing [${skillName}] in Mock Mode...`);
    const mockResponse = generateMockResponse(skillName, inputs);
    return res.json({
      success: true,
      mode: 'demo',
      data: mockResponse
    });
  }

  const { apiKey, isGemini } = keyInfo;

  // Live AI Execution
  try {
    // Determine target format
    let jsonResponseFormat = true;
    let systemInstructions = `You are an expert career coach and technical recruiter. 
You will execute the AI Job Hunting skill named: "${skillData.metadata.name || skillName}".
Description: ${skillData.metadata.description || ''}

Here are the operational rules and instructions for this skill:
${skillData.instructions}

CRITICAL: You must return the output as a valid JSON object. Do not include markdown code block formatting like \`\`\`json ... \`\`\` in your text, return raw JSON string only.`;

    // Load prompt from reusable prompt architecture
    let userPrompt = '';
    const promptsDir = path.join(__dirname, '../../prompts');
    const promptPath = path.join(promptsDir, `${skillName}.txt`);

    if (fs.existsSync(promptPath)) {
      let template = fs.readFileSync(promptPath, 'utf8');
      userPrompt = template;
      for (const [key, value] of Object.entries(inputs)) {
        const regex = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g');
        userPrompt = userPrompt.replace(regex, value || '');
      }
      // Clean up any remaining empty placeholders
      userPrompt = userPrompt.replace(/\{\{\s*\w+\s*\}\}/g, '');
    } else {
      userPrompt = `Here are the inputs:
${JSON.stringify(inputs, null, 2)}

Produce a valid JSON object matching the requested outputs of this skill.`;
    }

    let parsedData;

    if (isGemini) {
      console.log(`Executing [${skillName}] via Google Gemini Native API...`);
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `${systemInstructions}\n\n${userPrompt}`
                }
              ]
            }
          ],
          generationConfig: {
            responseMimeType: jsonResponseFormat ? 'application/json' : 'text/plain'
          }
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Gemini API returned status ${response.status}: ${errorText}`);
      }

      const resData = await response.json();
      const outputText = resData.candidates[0].content.parts[0].text.trim();
      parsedData = JSON.parse(outputText);

    } else {
      console.log(`Executing [${skillName}] via OpenAI API...`);
      const openai = new OpenAI({ apiKey });
      const response = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemInstructions },
          { role: 'user', content: userPrompt }
        ],
        response_format: jsonResponseFormat ? { type: "json_object" } : undefined,
        temperature: 0.7
      });

      const outputText = response.choices[0].message.content.trim();
      parsedData = JSON.parse(outputText);
    }
    
    res.json({
      success: true,
      mode: 'live',
      data: parsedData
    });

  } catch (error) {
    console.error('Error executing skill:', error);
    res.status(500).json({ 
      error: 'API execution failed', 
      details: error.message,
      suggestion: 'You can test in Demo Mode by removing or clearing your API Key.' 
    });
  }
});

// Intelligent Mock Data Generator for Demo/Demo fallback
function generateMockResponse(skillName, inputs) {
  const company = inputs.company || 'TechCorp';
  const role = inputs.role || 'Frontend Engineer';
  const recruiterName = inputs.recruiter_name || 'Alex';
  const techStack = inputs.tech_stack || 'React, Tailwind CSS, Node.js';
  
  switch (skillName) {
    case 'resume-review':
      return {
        score: 72,
        missingKeywords: ['Redux Toolkit', 'TypeScript', 'Jest', 'CI/CD Pipelines', 'AWS S3'],
        bulletPoints: [
          {
            original: 'Worked on frontend components using React.',
            improved: 'Designed and developed 15+ reusable frontend components using React and Redux, boosting UI loading performance by 25%.'
          },
          {
            original: 'Connected API endpoints to the client.',
            improved: 'Integrated 10+ RESTful APIs with Node.js and Express, implementing robust error handling and reducing data fetching latency by 15%.'
          }
        ],
        improvedSummary: 'Results-driven Software Engineer with 2+ years of experience specializing in the MERN stack. Proven track record of building responsive, accessible web applications and optimizing client-side performance. Adept at collaborating in agile environments to deliver high-quality, scalable code.',
        improvements: [
          'Quantify your achievements: Add metrics (e.g., % page load speed improvement, number of users) to your bullet points.',
          'Add a Dedicated Skills Section divided into Categories (Languages, Frameworks, Tools) to optimize for ATS scanners.',
          'Ensure your Github and LinkedIn links are updated and clickable at the top of your resume.'
        ]
      };

    case 'resume-tailor':
      return {
        tailoredResume: `# Professional Profile

Experienced Software Developer with deep expertise in **React.js**, **Node.js**, and modern web architectures. Passionate about implementing state-of-the-art dashboards, modular designs, and highly optimized UI components.

## Technical Skills

*   **Frontend:** React, Redux Toolkit, HTML5, CSS3, Tailwind CSS, JavaScript (ES6+), TypeScript
*   **Backend:** Node.js, Express.js, REST APIs, GraphQL
*   **Databases & Tools:** MongoDB, Git, Docker, Postman, Vitest

## Professional Experience

### Frontend Engineer | ${company} (Client project)
*   Architected modular React dashboard UI, integrating Tailwind CSS and HSL dark-theme styling, improving active user engagement metrics by 30%.
*   Refactored legacy React state management to Redux Toolkit, eliminating prop drilling and reducing application bundle size by 15%.
*   Built and maintained complex forms with custom validation, lowering user submission errors by 40%.
*   Collaborated on design system guidelines to maintain consistency across MERN stack applications.

### Software Engineer | CareerUpskill Inc.
*   Spearheaded development of 3 modern responsive web tools using Vite, React, and Express.
*   Injected ATS-optimized keywords naturally into project summaries, aligning team deliverables with client objectives.`
      };

    case 'jd-matcher':
      return {
        matchPercentage: 81,
        missingSkills: ['TypeScript', 'GraphQL', 'Docker'],
        missingKeywords: ['State Management', 'Agile Methodology', 'Unit Testing'],
        strengths: [
          'Excellent alignment with core React and Node.js requirements.',
          'Demonstrated capability in styling with Tailwind CSS and creating dark-mode layouts.',
          'Experience building responsive dashboard UIs.'
        ],
        suggestions: [
          'Mention TypeScript in your skills and project sections, even if it is a personal project.',
          'Add a line under your experience mentioning your participation in Agile scrum rituals and sprint planning.',
          'Specifically list Redux Toolkit or Context API to highlight your State Management knowledge.'
        ]
      };

    case 'cold-dm':
      return {
        message: `Hi ${recruiterName},\n\nI saw that ${company} is hiring for a ${role}, and wanted to reach out. I'm a software engineer specializing in ${techStack}. I've recently built dashboard UIs and AI tools using a similar stack, and would love to bring my expertise to the team. Are you open to a quick call this week to see if I'd be a good fit?\n\nBest regards,\n[Your Name]`
      };

    case 'cover-letter':
      return {
        coverLetter: `Dear Hiring Team,\n\nI am writing to express my enthusiastic interest in the ${role} position at ${company}. As a software developer specializing in ${techStack}, I have spent my career designing and implementing robust, user-centric web applications that solve real-world problems.\n\nIn my previous projects, I successfully built several React dashboards featuring real-time data syncs, dark-mode styling, and fully optimized loading states. For instance, I recently developed an AI-powered job assistant that helps job seekers tailor applications using modular workflows, demonstrating my ability to build clean modular architectures and integrate external APIs.\n\nI am particularly drawn to ${company} because of your commitment to technical innovation. I am confident that my experience with React, Node.js, and API integration makes me an ideal candidate for this role. Thank you for your time and consideration. I look forward to the possibility of discussing how I can contribute to your engineering goals.\n\nSincerely,\n[Your Name]`
      };

    case 'career-gap':
      return {
        shortSummary: `Dedicated Software Engineer who utilized a career break for intensive technical upskilling, mastering modern web frameworks, and completing freelance MERN stack projects.`,
        elevatorPitch: `During my recent gap, I took the opportunity to invest in my technical growth. I spent this time upskilling in TypeScript, Next.js, and Cloud deployments, and built three major open-source web applications. I also took on freelance work, which kept my development skills sharp. I am now fully prepared and excited to bring this upgraded skillset into a full-time ${role} role.`,
        linkedinSnippet: `I recently stepped away from full-time roles to focus on upskilling. During this time, I dove deep into TypeScript, Docker, and modular AI architectures. I'm returning to the market with a stronger, modernized skillset, eager to tackle challenging Fullstack and Frontend engineering roles.`
      };

    default:
      return {
        message: 'Skill execution complete in demo mode.'
      };
  }
}

module.exports = router;
