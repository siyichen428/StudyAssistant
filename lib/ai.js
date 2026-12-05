const fs = require('fs');
const path = require('path');

function loadLocalEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return {};
  return Object.fromEntries(fs.readFileSync(envPath, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
    const index = line.indexOf('=');
    return index < 0 ? [line, ''] : [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '')];
  }));
}

async function getKey() {
  const localEnv = loadLocalEnv();
  const keygenUrl = process.env.KEYGEN_URL || localEnv.KEYGEN_URL;
  const keygenToken = process.env.KEYGEN_TOKEN || localEnv.KEYGEN_TOKEN;
  if (!keygenUrl || !keygenToken) throw new Error('KEYGEN_URL and KEYGEN_TOKEN are missing.');
  const response = await fetch(new URL('/getKey', keygenUrl), { headers: { Authorization: `Bearer ${keygenToken}` }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Key service failed (${response.status}).`);
  const data = await response.json();
  const key = data.key || data.apiKey || data.api_key || data.data?.key || data.data?.apiKey;
  if (typeof key !== 'string' || !key.trim()) throw new Error('Key service did not return an AI key.');
  return key.trim();
}

async function askAI({ message, action, subject, grade = 6, gradeExample = '', brief, model, online = false }) {
  const apiKey = online ? await getKey() : loadLocalEnv().OPENAI_API_KEY;
  if (!apiKey) throw new Error(online ? 'The key service did not provide an AI key.' : 'OPENAI_API_KEY is missing from .env.');
  const gradeProfile = grade <= 2 ? 'early elementary: use very short sentences, familiar words, and counting or simple reading tasks' : grade <= 5 ? 'elementary: use clear explanations, basic multi-step tasks, and concrete examples' : grade <= 8 ? 'middle school: use age-appropriate vocabulary, reasoning, and multi-step practice' : grade <= 10 ? 'early high school: use more precise vocabulary, independent reasoning, and stronger evidence' : 'upper high school: use advanced vocabulary, deeper analysis, and rigorous evidence';
  const subjectLine = `Subject: ${subject || 'Other'}. Grade level: ${grade} is the student's minimum skill level. Grade profile: ${gradeProfile}. Never make the work easier than this grade. Example question for this grade: ${gradeExample || 'Create one appropriate example.'}`;
  const studyInput = message || 'No topic was provided. Create a friendly starter worksheet with a few age-appropriate practice questions and short hints.';
  const userMessage = action === 'check'
    ? `${subjectLine} Independently solve or verify the question before judging the student's attempt. Do not trust an answer key or claim from the student without checking it. Do not mark an empty, missing, ambiguous, or clearly incomplete attempt as correct. If the question does not contain enough information, say so in the explanation and return INCORRECT. Return exactly one of these formats, with no extra label: CORRECT or INCORRECT: followed by a short, kind explanation that teaches the method and helps the student try again. Never write the final answer, final number, correct choice, or completed solution. Do not shame the student.\n\nQuestion or activity:\n${studyInput}`
    : action === 'answer'
    ? `${subjectLine} Help the student solve the question without telling them the final answer. Give two or three useful clues, identify the method or first step, and ask a short guiding question. Check your reasoning so the clues are correct. If the question is ambiguous or missing information, say what is missing instead of guessing. For an essay or assignment, give an outline or evidence ideas without writing the whole submission. Do not ask for personal information. Student question:\n${studyInput}`
    : action === 'outline'
    ? `${subjectLine} Turn the student's essay idea or prompt into a clear outline, not an essay. Include a possible thesis direction, 2–4 main points, evidence or examples the student should find, and a conclusion plan. Use prompts and sentence starters where helpful. Do not write full paragraphs, a complete introduction, or the student's final essay. If the idea is too vague, ask one short clarifying question and still give a simple starter outline. Student essay idea:\n${studyInput}`
    : action === 'steps'
    ? `${subjectLine} The student says they cannot do this question or activity yet. Give a calm, numbered, step-by-step explanation that teaches the method. Start with what to identify, show the next small step, and include a quick check after each step. Give hints and reasoning, but stop before the final answer: never reveal the final number, correct choice, or completed solution. Question or activity:\n${studyInput}`
    : action === 'worksheet'
    ? `${subjectLine} Always produce a worksheet or practice activity, even when the student request is empty, one word, or very short. Start with the exact heading "Grade ${grade} ${subject || 'Other'} Practice". Create questions with one clear, checkable answer, solve each question privately, and verify the numbers, reasoning, and answer choices before responding. Include at least one clear example question at or above this grade level and a short hint, but do not give the answer unless asked. If the student asks for a different question, do not reuse the same wording, numbers, passage, or skill as the previous worksheet. If the student asks for an AMC 8 question, create one original AMC 8-style practice question for a middle-school student, with answer choices when helpful and a short hint. Do not copy a named contest's exact question. Give hints and practice, not completed schoolwork. Student input:\n${studyInput}`
    : `${subjectLine} Proofread this student work using only the text the student sent. Do not invent facts or pretend to verify sources you were not given. Give kind, short tips and an outline for improvement. Do not rewrite the whole assignment. Student input:\n${studyInput}`;
  const requestBody = { model, max_output_tokens: 320, instructions: `${brief}\n\nBefore responding, check your reasoning and correct obvious arithmetic, factual, or grammar mistakes. If the supplied work does not contain enough information to answer safely, say what is missing instead of guessing. Use only the student's supplied work and the selected grade/subject context; do not browse or add outside facts. Never ask for or repeat personal information. If the student includes a name, location, school, grade, or other personal detail, tell them to remove it. For a question-help request, give clues and the next step, not the final answer. For an outline request, provide planning bullets and prompts, never a complete essay. For schoolwork, provide hints, a method, feedback, and the next step rather than writing the complete assignment or essay.`, input: userMessage };
  let response;
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(requestBody), signal: AbortSignal.timeout(45000) });
      if (response.ok) break;
      lastError = new Error(`AI request failed (${response.status}).`);
      if (response.status < 500 && response.status !== 429) throw lastError;
    } catch (error) {
      lastError = error;
      if (error.name === 'AbortError' && attempt === 0) continue;
      if (attempt === 1) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  if (!response?.ok) throw lastError || new Error('AI request failed.');
  const data = await response.json();
  const outputText = data.output?.filter((item) => item.type === 'message').flatMap((item) => item.content || []).filter((content) => content.type === 'output_text').map((content) => content.text).join('\n').trim();
  return outputText || data.output_text?.trim() || 'Try again with a little more detail.';
}

module.exports = { askAI };
