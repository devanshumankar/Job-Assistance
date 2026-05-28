const fs = require('fs');
const path = require('path');

/**
 * Parses the frontmatter and body of a SKILL.md file.
 * @param {string} filePath - Absolute path to the skill markdown file.
 * @returns {object} { metadata: { name, description }, instructions: string }
 */
function parseSkillFile(filePath) {
  try {
    const rawContent = fs.readFileSync(filePath, 'utf8');
    
    // Match frontmatter block: --- [frontmatter] --- [body]
    const match = rawContent.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]*)$/);
    
    if (!match) {
      return {
        metadata: {},
        instructions: rawContent.trim()
      };
    }
    
    const frontmatterRaw = match[1];
    const instructions = match[2].trim();
    const metadata = {};
    
    frontmatterRaw.split('\n').forEach(line => {
      const parts = line.split(':');
      if (parts.length >= 2) {
        const key = parts[0].trim();
        const value = parts.slice(1).join(':').trim();
        metadata[key] = value;
      }
    });
    
    return {
      metadata,
      instructions
    };
  } catch (error) {
    console.error(`Error parsing skill file at ${filePath}:`, error);
    throw error;
  }
}

/**
 * Lists all available skills inside the skills/ directory.
 * @param {string} skillsDir - Absolute path to the skills directory.
 * @returns {Array<object>} Array of skill metadata.
 */
function listSkills(skillsDir) {
  try {
    const folders = fs.readdirSync(skillsDir);
    const skillsList = [];
    
    folders.forEach(folder => {
      const skillPath = path.join(skillsDir, folder, 'SKILL.md');
      if (fs.existsSync(skillPath)) {
        const { metadata } = parseSkillFile(skillPath);
        skillsList.push({
          id: folder,
          name: metadata.name || folder,
          description: metadata.description || ''
        });
      }
    });
    
    return skillsList;
  } catch (error) {
    console.error('Error listing skills:', error);
    return [];
  }
}

module.exports = {
  parseSkillFile,
  listSkills
};
