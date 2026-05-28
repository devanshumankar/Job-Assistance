const express = require('express');
const cors = require('cors');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const path = require('path');
const dotenv = require('dotenv');

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Enable CORS for frontend requests
app.use(cors());
app.use(express.json({ limit: '10mb' })); // support large resumes/job descriptions

// Set up Multer in-memory storage for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Import skills router
const skillsRouter = require('./routes/skills');
app.use('/api/skills', skillsRouter);

// Resume upload & text extraction endpoint
app.post('/api/upload-resume', upload.single('resume'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const { originalname, buffer } = req.file;
    const fileExtension = path.extname(originalname).toLowerCase();
    let extractedText = '';

    if (fileExtension === '.pdf') {
      console.log(`Parsing PDF file: ${originalname}`);
      const pdfData = await pdfParse(buffer);
      extractedText = pdfData.text;
    } else if (fileExtension === '.txt') {
      console.log(`Parsing TXT file: ${originalname}`);
      extractedText = buffer.toString('utf8');
    } else {
      return res.status(400).json({ error: 'Unsupported file format. Please upload a PDF or TXT file.' });
    }

    // Clean up excessive whitespace/newlines
    extractedText = extractedText
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (!extractedText) {
      return res.status(400).json({ error: 'The uploaded file appears to be empty or has no readable text.' });
    }

    res.json({
      success: true,
      filename: originalname,
      text: extractedText
    });

  } catch (error) {
    console.error('Error during resume upload and parsing:', error);
    res.status(500).json({ error: 'Failed to extract text from resume.', details: error.message });
  }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Start the server
app.listen(PORT, () => {
  console.log(`=========================================`);
  console.log(`AI Job Assistant Backend running on port ${PORT}`);
  console.log(`=========================================`);
});
