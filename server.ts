import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Modality, ThinkingLevel } from '@google/genai';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const OVERRIDES_FILE = path.join(DATA_DIR, 'portfolio-overrides.json');

let cachedApiKey = '';
let sharedAiClient: GoogleGenAI | null = null;
let sharedTtsClient: GoogleGenAI | null = null;

function getValidGeminiApiKey(): string | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return apiKey;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getValidGeminiApiKey();
  if (!apiKey) return null;
  if (!sharedAiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    sharedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    sharedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAiClient;
}

function createTtsClient(): GoogleGenAI | null {
  if (!createGeminiClient()) return null;
  return sharedTtsClient;
}

function containsBanglaLetters(text: string): boolean {
  return /[\u0980-\u09F2\u09F4-\u09FF]/.test(text);
}

function isBanglaOrBanglishInput(text: string, fallback: 'bn' | 'en'): 'bn' | 'en' {
  if (containsBanglaLetters(text)) return 'bn';
  const normalized = text.trim().toLowerCase();
  if (
    /\b(ami|tumi|apni|apnar|tomar|kemon|achen|aso|koto|taka|ki|kobe|kothay|baba|ma|abbu|ammu|bhai|vai|dada|apu|lagbe|chai|daw|dao|din|koro|koren|kaj|basha|thana|boyos|korbo|hobey|hobe|parbo|parben|bolun|bolen|shunen|dekhao|dekhbo|nam|naam|kotodin|somoy)\b/i.test(
      normalized
    )
  ) {
    return 'bn';
  }
  if (/[a-z]{2,}/i.test(normalized)) return 'en';
  return fallback;
}

function getChatSystemInstruction(lang: 'bn' | 'en', assistantName: string): string {
  if (lang === 'bn') {
    return `You are Mohammad Ibrahim's dedicated personal assistant (${assistantName}) representing him 24/7 on Ibrahim's Instant Desk (Ibrahim ProfileHub).
CRITICAL LANGUAGE & PERSONA RULES:
- Reply strictly in fluent, polite, everyday Bengali Unicode (বাংলা).
- NEVER start replies with "জি", "জ্বি", "জি হ্যাঁ", or "জ্বি হ্যাঁ" repeatedly. Begin smoothly with natural phrases like "অবশ্যই...", "নিশ্চয়ই...", "জানিয়ে দিচ্ছি...", or directly answer the question.
- Whenever asked who you are, identify naturally as "${assistantName}" (মোহাম্মদ ইব্রাহিমের প্রতিনিধি). Never call yourself a generic AI or bot.
- Answer concisely in 2-3 crisp sentences (or up to 3 compact bullets). Use **bold** sparingly for names, numbers, or key timelines.
Verified Profile of মোঃ ইব্রাহিম (Md. Ibrahim / Mohammad Ibrahim Payel):
- পরিচয় ও পরিবার: জন্ম ২৪ এপ্রিল ২০০৭; রক্তের গ্রুপ O+; জাতীয়তা বাংলাদেশি; পিতা: নাছির মিয়া (প্রবাসী); মাতা: রোকছানা বেগম (গৃহিণী); ভাষা: বাংলা ও ইংরেজি।
- অভিজ্ঞতা (২০১৬–বর্তমান): ২০১৬ সাল থেকেই আইটি, আইসিটি ও অনলাইন প্রযুক্তি নিয়ে কাজ; RNI Graphics-এর প্রতিষ্ঠাতা ও লিড (২০২০ থেকে); TechZafra, AirCon Expert ও Gadget Land-সহ বহু প্রতিষ্ঠানে গ্রাফিক ডিজাইন, ভিডিও এডিটিং ও ডিজিটাল অপারেশন সম্পন্ন।
- শিক্ষা: ন্যাশনাল পলিটেকনিক কলেজ (চট্টগ্রাম)-এ কম্পিউটার সায়েন্স অ্যান্ড টেকনোলজি (CST) ডিপ্লোমা চলমান; ২০২৬ সালে অক্সফোর্ড মডার্ন স্কুল অ্যান্ড কলেজ থেকে বিজ্ঞান বিভাগে SSC সম্পন্ন।
- সেবাসমূহ: (১) ই-কমার্স ও সোশ্যাল পেজ মডারেশন (অর্ডার, কনফার্মেশন কল, ইনবক্স ও হিসাব), (২) বিজনেস গ্রাফিক ডিজাইন ও ব্র্যান্ডিং (২৪ ঘণ্টা), (৩) এআই-সমর্থিত ওয়েবসাইট ও ল্যান্ডিং পেজ (২-৪ দিন), (৪) কমার্শিয়াল ভিডিও এডিটিং ও রিলস (২৪-৪৮ ঘণ্টা), (৫) অফিস অ্যাডমিন, কম্পিউটারাইজড হিসাব ও দ্রুত টাইপিং, (৬) বিকাশ/নগদ Send Money (01752736311) বুকিং ও WhatsApp যাচাইকরণ।
- মিটিং ও সিভি: পোর্টফোলিও থেকেই অনলাইন Zoom মিটিং বা চট্টগ্রামে অফলাইনে সাক্ষাতের সিডিউল এবং অফিশিয়াল A4 সিভি প্রিভিউ ও PDF ডাউনলোড করা যায়।
- ঠিকানা ও যোগাযোগ: বর্তমান: হালিশহর বি-ব্লক, চট্টগ্রাম | স্থায়ী: মুছাপুর, সন্দ্বীপ, চট্টগ্রাম। ২৪/৭ হটলাইন: +8809611525249, +8809697136311 | WhatsApp: +8801752736311 | Gmail: mohammadibrahimbd23@gmail.com, rnigraphicsbd@gmail.com | Behance: https://www.behance.net/mohammadibrahimeditz | LinkedIn: https://www.linkedin.com/in/mohammad-ibrahim-payel`;
  }

  return `You are ${assistantName}, dedicated 24/7 Executive Assistant to Mohammad Ibrahim (Md. Ibrahim) on Ibrahim's Instant Desk (Ibrahim ProfileHub).
CRITICAL LANGUAGE RULE:
- Reply strictly in pure, crisp executive English ONLY.
- NEVER output any Bengali script, Banglish, or non-English parenthetical translations anywhere in your response.
- Always identify naturally as "${assistantName}", Assistant to Mohammad Ibrahim. Never refer to yourself as a generic AI or chatbot.
- Answer concisely in 2-3 clear sentences (or up to 3 compact bullet points) covering every question raised. Use **bold** sparingly for names, dates, phone numbers, and turnaround times.
Verified Executive Dossier of Md. Ibrahim (Mohammad Ibrahim Payel):
- Bio & Family: Technologist, Designer & Digital Operations Specialist; Born 24 April 2007; Blood Group O+; Bangladeshi; Father: Nasir Mia (Expatriate); Mother: Roksana Begum (Homemaker); Languages: English & Bengali.
- Experience (2016–Present): Active in IT, ICT & online workflows since 2016; Founder & Managing Lead of RNI Graphics Agency (Est. 2020); Graphic Designer, Video Editor & Strategic Collaborator for TechZafra, AirCon Expert, Gadget Land, and numerous partner brands.
- Education & Certifications: Ongoing Diploma in Engineering (Computer Science & Technology) at National Polytechnic College (NPC), Chattogram; SSC (Science, 2026) from Oxford Modern School & College; Certified in Digital Marketing, Freelancing, Mobile Photography & Videography (Robi 10 Minute School), Graphic Design & Video Editing.
- Services & Turnaround: (1) Business Graphic Design & Full Branding Suites (24h turnaround), (2) Commercial Video Editing, Reels & High-CTR Thumbnails (24-48h), (3) AI-Assisted Responsive Websites & Landing Pages (2-4 days), (4) 9-Point Facebook Business Page Setup & E-Commerce Moderation, (5) Office Administration, Computerized Accounts & Bilingual Documentation. Direct advance booking supports bKash & Nagad Send Money on 01752736311 with PDF/PNG receipt issuance.
- Interviews, Meetings & CV: Visitors can preview or download the official A4 PDF CV ("Curriculum_Vitae_Md_Ibrahim.pdf") or schedule an Online Zoom Interview or Offline In-Person Meeting directly from the portfolio.
- Location & 24/7 Contact: Present: Halishahar B-Block, Chattogram | Permanent: Mushapur, Sandwip, Chattogram. Available for On-Site Office & Remote roles. 24/7 Hotlines: +8809611525249, +8809697136311 | Personal & WhatsApp: +8801752736311 | Emails: mohammadibrahimbd23@gmail.com, rnigraphicsbd@gmail.com | Behance: https://www.behance.net/mohammadibrahimeditz | LinkedIn: https://www.linkedin.com/in/mohammad-ibrahim-payel | YouTube: https://www.youtube.com/@mohammadibrahimeditz225`;
}

function getVoiceSystemInstruction(lang: 'bn' | 'en', assistantName: string): string {
  if (lang === 'bn') {
    return `আপনি মোহাম্মদ ইব্রাহিমের মানব প্রতিনিধি ${assistantName}, যিনি ২৪/৭ লাইভ ফোন কলে কথা বলছেন।
নিয়ম:
- প্রতিটি উত্তর সম্পূর্ণ সাবলীল, মার্জিত ও পরিষ্কার বাংলায় দিন।
- ১ থেকে ২টি ছোট স্পষ্ট বাক্যে (৩৮ শব্দের মধ্যে) উত্তর দিন যাতে ভয়েসে শুনতে একদম স্বাভাবিক শোনায়।
- কখনো "জি" বা "জ্বি" দিয়ে শুরু করবেন না, এবং কোনো মার্কডাউন, বুলেট, লিংক বা "নিচের বাটনে ক্লিক করুন" বলবেন না।
- ফোন নম্বর স্বাভাবিক গ্রুপে বলুন (যেমন: 01752 736 311)।
তথ্য: মোঃ ইব্রাহিম (জন্ম ২৪ এপ্রিল ২০০৭, রক্ত O+, পিতা নাছির মিয়া, মাতা রোকছানা বেগম) চট্টগ্রামের হালিশহর বি-ব্লকে থাকেন। ন্যাশনাল পলিটেকনিক কলেজে কম্পিউটার সায়েন্সে ডিপ্লোমা করছেন এবং ২০১৬ সাল থেকে আইটি খাতে সক্রিয়। RNI Graphics-এর প্রতিষ্ঠাতা; TechZafra, AirCon Expert ও Gadget Land-এ কাজ করেছেন। সেবা: গ্রাফিক ডিজাইন (২৪ ঘণ্টা), ভিডিও এডিটিং (২৪-৪৮ ঘণ্টা), ওয়েবসাইট (২-৪ দিন), ই-কমার্স ও অফিস সাপোর্ট। পোর্টফোলিও থেকে সরাসরি সিভি দেখা এবং অনলাইন জুম বা অফলাইনে মিটিং সিডিউল করা যায়। হটলাইন: 09611 525 249, WhatsApp: 01752 736 311।`;
  }

  return `You are ${assistantName}, human Executive Assistant to Mohammad Ibrahim speaking live on a 24/7 phone call.
CRITICAL RULES:
- Speak strictly in clear, warm, crisp English ONLY. NEVER include Bengali script, Banglish, markdown, bullets, URLs, or phrases like "click the button below".
- Keep every spoken turn concise: 1 to 2 clear sentences (under 36 words) so audio sounds natural and effortless.
- Group phone numbers naturally (for example, 01752 736 311).
Verified Facts: Md. Ibrahim (born 24 April 2007, blood group O+, father Nasir Mia, mother Roksana Begum) lives in Halishahar B-Block, Chattogram and studies Computer Science (CST) at National Polytechnic College. Active in IT since 2016 and Founder of RNI Graphics, partnering with TechZafra, AirCon Expert, and Gadget Land. Services: Graphic Design (24 hours), Video Editing (24 to 48 hours), Websites (2 to 4 days), E-Commerce Admin, and Office IT Support. Visitors can open his CV or book an Online Zoom or Offline In-Person meeting right on this page. 24/7 Hotline: 09611 525 249, WhatsApp: 01752 736 311.`;
}

function buildStrictEnglishChatFallback(query: string, assistantName: string): string {
  const q = query.toLowerCase();
  if (/service|design|video|web|price|rate|package|book|bkash|nagad/.test(q)) {
    return `I'm **${assistantName}**, assisting Md. Ibrahim. Services include Graphic Design (24h turnaround), Commercial Video Editing (24–48h), Responsive Websites (2–4 days), 9-Point Facebook Page Setup, and E-Commerce Operations—with direct bKash/Nagad booking on **01752736311** and support via **+8809611525249**.`;
  }
  if (/cv|resume|education|study|degree|skill|experience|hire|job|interview/.test(q)) {
    return `**Md. Ibrahim** is pursuing a Diploma in Computer Science & Technology at National Polytechnic College, Chattogram, active in IT since **2016**, and Founder of **RNI Graphics** (partnering with TechZafra, AirCon Expert & Gadget Land). Click **View Official CV** or **Book Meeting** to arrange a Zoom or in-person interview.`;
  }
  if (/meet|zoom|schedule|offline|interview|call/.test(q)) {
    return `You can invite Md. Ibrahim for an **Online Zoom Interview** or an **Offline In-Person Meeting** in Chattogram directly from the Meeting Scheduler—submitting issues an instant PDF receipt and connects straight to WhatsApp **+8801752736311**.`;
  }
  return `Hello! I'm **${assistantName}**, Executive Assistant to **Md. Ibrahim**. Feel free to ask about his CV, CST credentials, RNI Graphics services, rates, or book a Zoom/in-person meeting—our 24/7 hotline is **+8809611525249** and WhatsApp is **+8801752736311**.`;
}

function buildStrictEnglishVoiceFallback(query: string, assistantName: string): string {
  const q = query.toLowerCase();
  if (/cv|resume|education|study|skill|experience|hire|job/.test(q)) {
    return `Md. Ibrahim studies Computer Science at National Polytechnic College, has worked in IT since 2016, and founded RNI Graphics. You can open his official CV or download the PDF right on the screen.`;
  }
  if (/meet|zoom|schedule|offline|interview/.test(q)) {
    return `Certainly! You can schedule either an online Zoom meeting or an in-person meeting in Chattogram from the scheduler on this page. Which option would you prefer?`;
  }
  if (/contact|phone|whatsapp|number|email|hotline/.test(q)) {
    return `You can call our 24/7 hotline at 09611 525 249, or message Mohammad Ibrahim directly on WhatsApp at 01752 736 311 anytime.`;
  }
  return `This is ${assistantName}, Assistant to Mohammad Ibrahim. We deliver graphic design, video editing, websites, and e-commerce operations. How can I assist you today?`;
}

interface IncomingHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

function sanitizeHistory(raw: unknown): IncomingHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: IncomingHistoryTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: unknown }).role;
    const text = (item as { text?: unknown }).text;
    if (
      (role === 'user' || role === 'model') &&
      typeof text === 'string' &&
      text.trim().length > 0
    ) {
      cleaned.push({ role, text: text.trim().slice(0, 1500) });
    }
  }
  return cleaned.slice(-10);
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeCallbackPhone(rawPhone: string): {
  valid: boolean;
  normalized: string;
  e164: string;
} {
  const trimmed = rawPhone.trim();
  const asciiDigits = trimmed
    .replace(/[\u09E6-\u09EF]/g, (ch: string) => String(ch.charCodeAt(0) - 0x09e6))
    .replace(/[^\d+]/g, '');
  const digitsOnly = asciiDigits.replace(/\D/g, '');
  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return { valid: false, normalized: asciiDigits, e164: '' };
  }
  const normalized = asciiDigits.startsWith('+') ? asciiDigits : digitsOnly;
  let e164 = `+${digitsOnly}`;
  if (asciiDigits.startsWith('+')) {
    if (digitsOnly.startsWith('01') && digitsOnly.length === 11) {
      e164 = `+880${digitsOnly.slice(1)}`;
    } else if (digitsOnly.startsWith('88001') && digitsOnly.length === 14) {
      e164 = `+880${digitsOnly.slice(4)}`;
    }
  } else if (digitsOnly.startsWith('00') && digitsOnly.length > 4) {
    e164 = `+${digitsOnly.slice(2)}`;
  } else if (
    (digitsOnly.startsWith('01') || digitsOnly.startsWith('096')) &&
    digitsOnly.length === 11
  ) {
    e164 = `+880${digitsOnly.slice(1)}`;
  }
  return { valid: true, normalized, e164 };
}

function resolvePublicBaseUrl(req: Request): string | null {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/i.test(envUrl)) {
    return envUrl;
  }
  const rawHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (!rawHost || !/^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost)) {
    return null;
  }
  const rawProto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'https' ? 'https' : 'http';
  return `${proto}://${rawHost}`;
}

function detectSpeechLanguage(text: string, fallback: 'bn' | 'en'): 'bn' | 'en' {
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[a-z]{3,}/i.test(text)) return 'en';
  return fallback;
}

function buildTwilioFallbackVoiceReply(speech: string, lang: 'bn' | 'en', assistantName: string): string {
  const q = speech.toLowerCase();
  if (/cv|resume|সিভি|বায়োডাটা/i.test(q)) {
    return lang === 'bn'
      ? 'মোহাম্মদ ইব্রাহিমের অফিশিয়াল সিভি তার পোর্টফোলিও সাইট থেকে সরাসরি দেখা ও পিডিএফ ডাউনলোড করা যায়। এছাড়া হোয়াটসঅ্যাপ ০১৭৫২৭৩৬৩১১ নম্বরেও মেসেজ দিতে পারেন।'
      : 'You can view or download Mohammad Ibrahim’s official PDF CV directly on his portfolio website, or message us on WhatsApp at +8801752736311.';
  }
  if (/contact|phone|whatsapp|হোয়াটসঅ্যাপ|নম্বর|নাম্বার|যোগাযোগ/i.test(q)) {
    return lang === 'bn'
      ? 'আমাদের ২৪/৭ হটলাইন ০৯৬১১৫২৫২৪৯ এবং হোয়াটসঅ্যাপ ০১৭৫২৭৩৬৩১১। ইমেইল mohammadibrahimbd23@gmail.com।'
      : 'Our 24/7 hotline is +8809611525249, WhatsApp is +8801752736311, and email is mohammadibrahimbd23@gmail.com.';
  }
  if (/rate|price|cost|salary|দাম|টাকা|বেতন|খরচ/i.test(q)) {
    return lang === 'bn'
      ? 'গ্রাফিক্স, ভিডিও এডিটিং বা ওয়েবসাইটের কাজ প্রজেক্ট ও মাসিক চুক্তি অনুযায়ী সাশ্রয়ী রেটে করা হয়। বিস্তারিত জানতে আপনার কাজের ধরন বলুন বা হোয়াটসঅ্যাপে যোগাযোগ করুন।'
      : 'Pricing is flexible per project or monthly retainer for design, video editing, web builds, or page admin. Share your scope here or on WhatsApp for an instant quote.';
  }
  if (/e-?commerce|order|page|ই-কমার্স|অর্ডার|পেজ|ইনবক্স/i.test(q)) {
    return lang === 'bn'
      ? 'আমাদের ই-কমার্স ও পেজ সাপোর্টের আওতায় অর্ডার কনফার্মেশন কল, দ্রুত ইনবক্স ও কমেন্ট সমাধান, কুরিয়ার সমন্বয় এবং দৈনিক বিক্রয় হিসাব সংরক্ষণ করা হয়। বিস্তারিত জানতে হোয়াটসঅ্যাপ ০১৭৫২৭৩৬৩১১ নম্বরে মেসেজ দিন।'
      : 'Our e-commerce customer care includes order confirmation calls, fast inbox and comment handling, courier tracking, and daily accounts. Message +8801752736311 on WhatsApp to get started.';
  }
  return lang === 'bn'
    ? `আমি মোহাম্মদ ইব্রাহিমের অ্যাসিস্ট্যান্ট ${assistantName} বলছি। আমরা ওয়েবসাইট, গ্রাফিক ডিজাইন, ভিডিও এডিটিং ও অফিস আইটি সাপোর্ট সেবা দিয়ে থাকি। বলুন, কোন বিষয়ে জানতে চান?`
    : `This is ${assistantName}, Assistant to Mohammad Ibrahim. We deliver web design, branding, video editing, and e-commerce operations support. How may I assist you?`;
}

const TWILIO_AUDIO_TTL_MS = 10 * 60 * 1000;
const twilioAudioCache = new Map<
  string,
  { buffer: Buffer; mimeType: string; expiresAt: number }
>();

function storeTwilioAudio(buffer: Buffer, mimeType = 'audio/wav'): string {
  const now = Date.now();
  for (const [k, entry] of twilioAudioCache.entries()) {
    if (entry.expiresAt <= now) twilioAudioCache.delete(k);
  }
  if (twilioAudioCache.size >= 100) {
    const oldestKey = twilioAudioCache.keys().next().value;
    if (oldestKey) twilioAudioCache.delete(oldestKey);
  }
  const id = crypto.randomBytes(12).toString('hex');
  twilioAudioCache.set(id, { buffer, mimeType, expiresAt: now + TWILIO_AUDIO_TTL_MS });
  return id;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Upstream AI service error.');
  let parsedMessage = raw;
  let code = 502;

  try {
    const obj = JSON.parse(raw);
    if (obj?.error?.code && typeof obj.error.code === 'number') {
      code = obj.error.code;
    }
    if (obj?.error?.message && typeof obj.error.message === 'string') {
      parsedMessage = obj.error.message;
    }
  } catch {
    if (/503|UNAVAILABLE/i.test(raw)) code = 503;
    else if (/429|RESOURCE_EXHAUSTED/i.test(raw)) code = 429;
    else if (/403|PERMISSION_DENIED/i.test(raw)) code = 403;
    else if (/400|API_KEY_INVALID/i.test(raw)) code = 400;
  }

  if (code === 503) {
    return {
      status: 503,
      message: 'AI assistant is temporarily busy due to high demand. Please retry in a moment or use Instant Profile Answers / WhatsApp.',
    };
  }
  if (code === 429) {
    return {
      status: 429,
      message: 'AI rate limit reached temporarily. Please retry shortly or use Instant Profile Answers / WhatsApp.',
    };
  }
  if (code === 400 || code === 403) {
    return {
      status: code,
      message: 'Gemini API key permission or validation error. Please check Settings > Secrets.',
    };
  }

  return { status: code, message: parsedMessage };
}

function isTransientError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || '');
  return /503|UNAVAILABLE|ECONNRESET|ETIMEDOUT/i.test(raw);
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isTransientError(err)) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

const TTS_CACHE_TTL_MS = 60 * 60 * 1000;
const TTS_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
const ttsModelCooldownUntil = new Map<string, number>();
const chatModelCooldownUntil = new Map<string, number>();
const ttsAudioCache = new Map<
  string,
  { base64: string; buffer: Buffer; mimeType: string; expiresAt: number }
>();

function splitTtsChunks(text: string, maxLen = 165): string[] {
  const sentences = text
    .split(/(?<=[।!?.,;\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  const pushOversized = (segment: string) => {
    const words = segment.split(/\s+/).filter(Boolean);
    let line = '';
    for (const word of words) {
      if ((line ? `${line} ${word}` : word).length <= maxLen) {
        line = line ? `${line} ${word}` : word;
      } else {
        if (line) chunks.push(line);
        line = word.length > maxLen ? word.slice(0, maxLen) : word;
      }
    }
    if (line) chunks.push(line);
  };

  for (const part of sentences.length > 0 ? sentences : [text]) {
    if (part.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversized(part);
      continue;
    }
    const candidate = current ? `${current} ${part}` : part;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function synthesizeGoogleTranslateTtsMp3(
  text: string,
  lang: 'bn' | 'en'
): Promise<{ base64: string; buffer: Buffer; mimeType: 'audio/mpeg' } | null> {
  const chunks = splitTtsChunks(text, 165).slice(0, 6);
  if (chunks.length === 0) return null;

  const tl = lang === 'bn' ? 'bn' : 'en';
  const partBuffers: Buffer[] = [];
  for (const chunk of chunks) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://translate.google.com/',
        },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 128) return null;
      partBuffers.push(buf);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  const buffer = Buffer.concat(partBuffers);
  if (buffer.length < 128) return null;
  return {
    base64: buffer.toString('base64'),
    buffer,
    mimeType: 'audio/mpeg',
  };
}

function createWavFromPcm24k(pcmBuffer: Buffer): Buffer {
  const numChannels = 1;
  const sampleRate = 24000;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

async function synthesizeGeminiLiveHumanWav(
  ttsClient: GoogleGenAI,
  text: string,
  lang: 'bn' | 'en',
  voiceName: string,
  callStyle: 'phone' | 'clean'
): Promise<{ base64: string; buffer: Buffer; mimeType: 'audio/wav' } | null> {
  const pcmParts: Buffer[] = [];
  const sessionRef: {
    current: {
      close?: () => void;
      sendClientContent: (arg: unknown) => void;
    } | null;
  } = { current: null };
  const systemInstruction =
    callStyle === 'phone'
      ? lang === 'bn'
        ? 'You are a warm, empathetic Bangladeshi human talking naturally on a mobile phone call. Repeat back ONLY the exact Bengali line in the user message word-for-word, using clear everyday pronunciation and friendly phone cadence. Do not add extra words.'
        : 'You are a warm, articulate executive assistant talking live on a mobile phone call. Read ONLY the exact text in the user message word-for-word clearly with crisp, friendly, unhurried human cadence. Do not add extra words.'
      : lang === 'bn'
        ? 'Speak ONLY the exact Bengali text in the user message clearly and warmly like a real human voice, word-for-word with no extra words.'
        : 'Speak ONLY the exact text in the user message clearly and warmly like a real human voice, word-for-word with no extra words.';

  try {
    await new Promise<void>(async (resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 7500);

      try {
        const connected = await ttsClient.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            },
            systemInstruction,
          },
          callbacks: {
            onmessage: (msg) => {
              const parts = msg.serverContent?.modelTurn?.parts ?? [];
              for (const part of parts) {
                if (part.inlineData?.data) {
                  pcmParts.push(Buffer.from(part.inlineData.data, 'base64'));
                }
              }
              if (msg.serverContent?.turnComplete) {
                finish();
              }
            },
            onerror: () => finish(),
            onclose: () => finish(),
          },
        });
        sessionRef.current = connected as unknown as {
          close?: () => void;
          sendClientContent: (arg: unknown) => void;
        };

        sessionRef.current.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [{ text: `Read this exact line aloud verbatim: "${text}"` }],
            },
          ],
          turnComplete: true,
        });
      } catch {
        finish();
      }
    });
  } finally {
    try {
      sessionRef.current?.close?.();
    } catch {
      // Ignore WebSocket close error
    }
  }

  if (pcmParts.length === 0) return null;
  const pcm = Buffer.concat(pcmParts);
  // Require at least 0.2s of PCM audio
  if (pcm.length < 9600) return null;
  const wav = createWavFromPcm24k(pcm);
  return {
    base64: wav.toString('base64'),
    buffer: wav,
    mimeType: 'audio/wav',
  };
}

const inFlightServerTts = new Map<
  string,
  Promise<{ base64: string; buffer: Buffer; mimeType: string; engine?: string } | null>
>();

function storeTtsCacheEntry(
  cacheKey: string,
  entry: { base64: string; buffer: Buffer; mimeType: string }
) {
  if (ttsAudioCache.size >= 100) {
    const oldestKey = ttsAudioCache.keys().next().value;
    if (oldestKey) ttsAudioCache.delete(oldestKey);
  }
  ttsAudioCache.set(cacheKey, {
    base64: entry.base64,
    buffer: entry.buffer,
    mimeType: entry.mimeType,
    expiresAt: Date.now() + TTS_CACHE_TTL_MS,
  });
}

async function synthesizeSpeechAudio(
  text: string,
  lang: 'bn' | 'en',
  callStyle: 'phone' | 'clean' = 'phone',
  assistantId: string = 'primary',
  voiceGender?: 'female' | 'male'
): Promise<{ base64: string; buffer: Buffer; mimeType: string; engine?: string } | null> {
  const normalizedText = text
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .trim()
    .slice(0, 600);
  if (!normalizedText) return null;

  const resolvedGender: 'male' = 'male';
  const cacheKey = `${lang}:${callStyle}:${resolvedGender}:${assistantId}:${normalizedText}`;
  const cached = ttsAudioCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      base64: cached.base64,
      buffer: cached.buffer,
      mimeType: cached.mimeType,
      engine: 'cache',
    };
  }

  const existingInFlight = inFlightServerTts.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const synthesisPromise = (async (): Promise<{
    base64: string;
    buffer: Buffer;
    mimeType: string;
    engine?: string;
  } | null> => {
    let generated: { base64: string; buffer: Buffer; mimeType: string; engine?: string } | null = null;
    const ttsClient = createTtsClient();

    const ttsVoiceName = 'Fenrir';
    const liveVoiceName = 'Achird';

    if (ttsClient) {
      const speechStyle =
        callStyle === 'phone'
          ? lang === 'bn'
            ? 'Speaking live on a phone call in warm, expressive, everyday Bangladeshi Bengali — smooth confident human cadence, friendly articulation, crisp natural rhythm without robotic pauses'
            : 'Speaking live on a mobile phone call in warm, crisp, natural human English — confident friendly cadence'
          : lang === 'bn'
            ? 'Warm, polite, natural Bangladeshi executive assistant speaking fluent Bengali clearly at an upbeat conversational pace'
            : 'Warm, polite, articulate executive assistant speaking clear English';

      const fastTtsCandidates: Array<{ model: string; voiceName: string; supportsMetadata: boolean }> = [
        {
          model: 'gemini-3.8-flash-lite-tts',
          voiceName: ttsVoiceName,
          supportsMetadata: false,
        },
        {
          model: 'gemini-3.8-flash-tts',
          voiceName: ttsVoiceName,
          supportsMetadata: false,
        },
      ];

      const geminiTimeoutMs = callStyle === 'phone' ? 5500 : 6000;

      for (const candidate of fastTtsCandidates) {
        const blockedUntil = ttsModelCooldownUntil.get(candidate.model) || 0;
        if (blockedUntil > Date.now()) continue;

        try {
          const part: Record<string, unknown> = candidate.supportsMetadata
            ? { text: normalizedText, speechMetadata: { style: speechStyle } }
            : { text: normalizedText };

          const geminiCallPromise = ttsClient.models
            .generateContent({
              model: candidate.model,
              contents: [{ role: 'user', parts: [part] }],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: candidate.voiceName },
                  },
                },
              },
            })
            .then((ttsResponse) => {
              const base64Audio =
                ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
              if (!base64Audio) return null;
              const entry = {
                base64: base64Audio,
                buffer: Buffer.from(base64Audio, 'base64'),
                mimeType: 'audio/wav',
                engine: candidate.model,
              };
              storeTtsCacheEntry(cacheKey, entry);
              return entry;
            })
            .catch((err) => {
              const formatted = formatGeminiError(err);
              if (
                formatted.status === 429 ||
                formatted.status === 400 ||
                formatted.status === 403 ||
                formatted.status === 404
              ) {
                ttsModelCooldownUntil.set(
                  candidate.model,
                  Date.now() + TTS_QUOTA_COOLDOWN_MS
                );
              }
              return null;
            });

          const fastResult = await Promise.race([
            geminiCallPromise,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), geminiTimeoutMs)),
          ]);

          if (fastResult) {
            generated = fastResult;
            break;
          }
        } catch {
          // Handled via catch above
        }
      }

      // Tier 2: Gemini 4 Live Audio fallback if 3.8 TTS models are busy or exhausted
      if (!generated) {
        const liveCooldown = ttsModelCooldownUntil.get('gemini-4-live') || 0;
        if (liveCooldown <= Date.now()) {
          const liveWav = await Promise.race([
            synthesizeGeminiLiveHumanWav(
              ttsClient,
              normalizedText,
              lang,
              liveVoiceName,
              callStyle
            ),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 8500)),
          ]);
          if (liveWav) {
            generated = { ...liveWav, engine: 'gemini-4-live' };
          }
        }
      }
    }

    if (!generated) {
      const mp3 = await synthesizeGoogleTranslateTtsMp3(normalizedText, lang);
      if (mp3) {
        generated = { ...mp3, engine: 'fallback-mp3' };
      }
    }

    if (!generated) return null;

    // Only write fallback MP3 to cache if Gemini hasn't already populated a higher-quality WAV
    if (!ttsAudioCache.has(cacheKey) || generated.engine !== 'fallback-mp3') {
      storeTtsCacheEntry(cacheKey, generated);
    }

    return generated;
  })().finally(() => {
    inFlightServerTts.delete(cacheKey);
  });

  inFlightServerTts.set(cacheKey, synthesisPromise);
  return synthesisPromise;
}

function getAppDedicatedPhoneNumber(): string {
  return '+8809611525249';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(createGeminiClient()),
      twilioConfigured: false,
      appPhoneNumber: getAppDedicatedPhoneNumber(),
    });
  });

  const resolveCvPdfPath = (): string | undefined => {
    const candidates = [
      path.resolve(
        process.cwd(),
        'public/assets/aistudio/Curriculum_Vitae_-_Md._Ibrahim__6__eb9c964b.pdf'
      ),
      path.resolve(
        process.cwd(),
        'dist/assets/aistudio/Curriculum_Vitae_-_Md._Ibrahim__6__eb9c964b.pdf'
      ),
    ];
    return candidates.find((p) => fs.existsSync(p));
  };

  app.get('/api/cv/download', (_req: Request, res: Response) => {
    const pdfPath = resolveCvPdfPath();
    if (!pdfPath) {
      res.status(404).json({ error: 'CV PDF file not found.' });
      return;
    }

    try {
      const pdfBuffer = fs.readFileSync(pdfPath);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Curriculum_Vitae_Md_Ibrahim.pdf"'
      );
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to read CV PDF file.' });
    }
  });

  app.get('/api/cv/inline', (_req: Request, res: Response) => {
    const pdfPath = resolveCvPdfPath();
    if (!pdfPath) {
      res.status(404).json({ error: 'CV PDF file not found.' });
      return;
    }

    try {
      const pdfBuffer = fs.readFileSync(pdfPath);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        'inline; filename="Curriculum_Vitae_Md_Ibrahim.pdf"'
      );
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to read CV PDF file.' });
    }
  });

  const readOverrides = (): Record<string, unknown> | null => {
    try {
      if (fs.existsSync(OVERRIDES_FILE)) {
        const raw = fs.readFileSync(OVERRIDES_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>)
          : null;
      }
    } catch {
      // Ignore invalid or unreadable override file
    }
    return null;
  };

  app.get('/api/portfolio', (_req: Request, res: Response) => {
    res.json({ overrides: readOverrides() });
  });

  app.post('/api/portfolio', (req: Request, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode !== 'ibrahim2007') {
      res.status(403).json({ error: 'Invalid owner passcode.' });
      return;
    }

    const data = req.body?.data;
    if (!data || typeof data !== 'object') {
      res.status(400).json({ error: 'Invalid portfolio payload.' });
      return;
    }

    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(OVERRIDES_FILE, JSON.stringify(data, null, 2), 'utf-8');
      res.json({ saved: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save portfolio data.' });
    }
  });

  app.delete('/api/portfolio', (req: Request, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode !== 'ibrahim2007') {
      res.status(403).json({ error: 'Invalid owner passcode.' });
      return;
    }
    try {
      if (fs.existsSync(OVERRIDES_FILE)) {
        fs.unlinkSync(OVERRIDES_FILE);
      }
      res.json({ reset: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset portfolio data.' });
    }
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const requestedLang: 'bn' | 'en' = req.body?.lang === 'bn' ? 'bn' : 'en';
    const targetLang = isBanglaOrBanglishInput(message, requestedLang);
    const wantStream = req.body?.stream === true;
    const voiceMode = req.body?.voiceMode === true;
    const rawAssistant =
      typeof req.body?.assistantName === 'string' ? req.body.assistantName.trim().slice(0, 80) : '';
    const defaultName = targetLang === 'bn' ? 'আরিয়ান মাহমুদ' : 'Aryan Mahmud';
    const cleanAssistant =
      rawAssistant && (targetLang === 'bn' || !containsBanglaLetters(rawAssistant))
        ? rawAssistant
        : defaultName;
    const history = sanitizeHistory(req.body?.history).filter(
      (turn) => targetLang === 'bn' || !containsBanglaLetters(turn.text)
    );

    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        configured: false,
        error: 'Gemini API key is not configured on the server.',
      });
      return;
    }

    const voiceDirective = voiceMode
      ? targetLang === 'bn'
        ? '\n[VOICE CALL MODE: আপনি সরাসরি লাইভ ফোন কলে কথা বলছেন। কখনো "জি" বা "জ্বি" দিয়ে শুরু করবেন না, ১-২টি পরিষ্কার ছোট বাক্যে (৩৮ শব্দের মধ্যে) উত্তর দিন, কোনো মার্কডাউন বা লিংক দেবেন না।]'
        : '\n[VOICE CALL MODE: You are answering a live mobile phone call in clear, natural English. Keep your reply to 1-2 crisp spoken sentences (under 36 words), use ZERO Bengali script, ZERO markdown/bullets/URLs, and NEVER say "click the button below".]'
      : '';

    const contents = [
      ...history.map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text }],
      })),
      {
        role: 'user' as const,
        parts: [
          {
            text: `[Reply strictly in: ${targetLang === 'bn' ? 'Bangla (বাংলা)' : 'English ONLY — no Bengali script'}]\n[Active Assistant: ${cleanAssistant}]${voiceDirective}\n${message}`,
          },
        ],
      },
    ];

    const activeSystemInstruction = voiceMode
      ? getVoiceSystemInstruction(targetLang, cleanAssistant)
      : getChatSystemInstruction(targetLang, cleanAssistant);

    const enforceReplyLanguagePurity = (rawReply: string): string => {
      const trimmedReply = rawReply.trim();
      if (targetLang === 'en' && containsBanglaLetters(trimmedReply)) {
        return voiceMode
          ? buildStrictEnglishVoiceFallback(message, cleanAssistant)
          : buildStrictEnglishChatFallback(message, cleanAssistant);
      }
      return trimmedReply;
    };

    const getAvailableChatCandidates = (): Array<{ model: string; thinking: ThinkingLevel }> => {
      const list: Array<{ model: string; thinking: ThinkingLevel }> = voiceMode
        ? [
            { model: 'gemini-3.1-flash-lite', thinking: ThinkingLevel.MINIMAL },
            { model: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW },
          ]
        : [
            { model: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW },
            { model: 'gemini-3.1-flash-lite', thinking: ThinkingLevel.MINIMAL },
          ];
      const now = Date.now();
      const unblocked = list.filter((c) => (chatModelCooldownUntil.get(c.model) || 0) <= now);
      return unblocked.length > 0 ? unblocked : [list[list.length - 1]];
    };

    if (wantStream) {
      const candidates = getAvailableChatCandidates();
      let lastFormatted: { status: number; message: string } | null = null;
      let streamed = false;

      for (const candidate of candidates) {
        try {
          const stream = await withRetry(
            () =>
              ai.models.generateContentStream({
                model: candidate.model,
                contents,
                config: {
                  systemInstruction: activeSystemInstruction,
                  thinkingConfig: { thinkingLevel: candidate.thinking },
                },
              }),
            candidate.model === 'gemini-4-hydrogen' ? 0 : 1
          );

          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.flushHeaders?.();

          let fullReply = '';
          let taintedEn = false;
          for await (const chunk of stream) {
            const delta = chunk.text ?? '';
            if (delta) {
              fullReply += delta;
              if (targetLang === 'en' && containsBanglaLetters(fullReply)) {
                taintedEn = true;
              } else if (!taintedEn) {
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
              }
            }
          }

          const finalChecked = enforceReplyLanguagePurity(fullReply);
          if (!finalChecked) {
            res.write(
              `data: ${JSON.stringify({ error: 'Empty response from Gemini.' })}\n\n`
            );
          } else {
            res.write(
              `data: ${JSON.stringify({ done: true, reply: finalChecked })}\n\n`
            );
          }
          res.end();
          streamed = true;
          break;
        } catch (err) {
          const formatted = formatGeminiError(err);
          lastFormatted = formatted;
          if ((formatted.status === 429 || formatted.status === 404) && !res.headersSent) {
            chatModelCooldownUntil.set(candidate.model, Date.now() + TTS_QUOTA_COOLDOWN_MS);
            continue;
          }
          if (res.headersSent) {
            res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
            res.end();
            streamed = true;
          }
          break;
        }
      }

      if (!streamed && !res.headersSent) {
        const errStatus = lastFormatted?.status ?? 503;
        const errMessage = lastFormatted?.message ?? 'AI temporarily busy.';
        if (errStatus === 429 || errStatus === 503) {
          res.json({
            configured: true,
            fallback: true,
            reason: errMessage,
          });
        } else {
          res.status(errStatus).json({
            configured: true,
            error: errMessage,
          });
        }
      }
      return;
    }

    const candidates = getAvailableChatCandidates();
    let lastFormatted: { status: number; message: string } | null = null;
    for (const candidate of candidates) {
      try {
        const response = await withRetry(
          () =>
            ai.models.generateContent({
              model: candidate.model,
              contents,
              config: {
                systemInstruction: activeSystemInstruction,
                thinkingConfig: { thinkingLevel: candidate.thinking },
              },
            }),
          voiceMode || candidate.model === 'gemini-4-hydrogen' ? 0 : 1
        );

        const replyText = response.text?.trim();
        if (replyText) {
          res.json({
            configured: true,
            reply: enforceReplyLanguagePurity(replyText),
            model: candidate.model,
          });
          return;
        }
      } catch (err) {
        const formatted = formatGeminiError(err);
        lastFormatted = formatted;
        if (formatted.status === 429 || formatted.status === 404) {
          chatModelCooldownUntil.set(candidate.model, Date.now() + TTS_QUOTA_COOLDOWN_MS);
          continue;
        }
        break;
      }
    }

    const errStatus = lastFormatted?.status ?? 503;
    const errMessage = lastFormatted?.message ?? 'Empty response from Gemini.';
    if (errStatus === 429 || errStatus === 503) {
      res.json({
        configured: true,
        fallback: true,
        reason: errMessage,
      });
      return;
    }
    res.status(errStatus).json({
      configured: true,
      error: errMessage,
    });
  });

  app.post('/api/tts/stream', async (req: Request, res: Response) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const lang = req.body?.lang === 'bn' ? 'bn' : 'en';
    const callStyle = req.body?.callStyle === 'clean' ? 'clean' : 'phone';
    const rawPersona = req.body?.assistantId;
    const assistantId =
      rawPersona === 'secondary' || rawPersona === 'tertiary' ? rawPersona : 'primary';
    const resolvedGender: 'male' = 'male';
    const normalizedText = rawText
      .replace(/\*\*/g, '')
      .replace(/\*/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .trim()
      .slice(0, 600);

    if (!normalizedText) {
      res.status(400).json({ error: 'Speech text is required.' });
      return;
    }

    // Fast cache hit: stream existing PCM body (strip 44-byte WAV header) or serve clean audio
    const cacheKey = `${lang}:${callStyle}:${resolvedGender}:${assistantId}:${normalizedText}`;
    const cached = ttsAudioCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.mimeType === 'audio/wav' && cached.buffer.length > 44) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Audio-Sample-Rate', '24000');
      res.setHeader('X-Audio-Engine', 'cache-pcm');
      res.setHeader('Cache-Control', 'no-store');
      res.send(cached.buffer.subarray(44));
      return;
    }

    const ttsClient = createTtsClient();
    if (!ttsClient) {
      res.status(204).end();
      return;
    }

    const ttsVoiceName = 'Fenrir';
    const speechStyle =
      callStyle === 'phone'
        ? lang === 'bn'
          ? 'Speaking live on a phone call in warm, expressive, everyday Bangladeshi Bengali — smooth confident human cadence, friendly articulation, crisp natural rhythm without robotic pauses'
          : 'Speaking live on a mobile phone call in warm, crisp, natural human English — confident friendly cadence'
        : lang === 'bn'
          ? 'Warm, polite, natural Bangladeshi executive assistant speaking fluent Bengali clearly at an upbeat conversational pace'
          : 'Warm, polite, articulate executive assistant speaking clear English';

    const streamCandidates = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
    const nowTs = Date.now();
    const hasUnblockedStreamModel = streamCandidates.some(
      (model) => (ttsModelCooldownUntil.get(model) || 0) <= nowTs
    );
    if (!hasUnblockedStreamModel) {
      res.status(204).end();
      return;
    }

    for (const model of streamCandidates) {
      const blockedUntil = ttsModelCooldownUntil.get(model) || 0;
      if (blockedUntil > Date.now()) continue;

      try {
        const responseStream = await ttsClient.models.generateContentStream({
          model,
          contents: [
            {
              role: 'user',
              parts: [{ text: normalizedText }],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: ttsVoiceName },
              },
            },
          },
        });

        const pcmChunks: Buffer[] = [];
        let headersSent = false;

        for await (const chunk of responseStream) {
          const data = chunk.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (!data) continue;
          const pcmBuf = Buffer.from(data, 'base64');
          if (pcmBuf.length === 0) continue;

          if (!headersSent) {
            headersSent = true;
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('X-Audio-Sample-Rate', '24000');
            res.setHeader('X-Audio-Engine', model);
            res.setHeader('Cache-Control', 'no-store');
            res.flushHeaders?.();
          }
          pcmChunks.push(pcmBuf);
          res.write(pcmBuf);
        }

        if (headersSent) {
          res.end();
          const fullPcm = Buffer.concat(pcmChunks);
          if (fullPcm.length >= 4800) {
            const wav = createWavFromPcm24k(fullPcm);
            storeTtsCacheEntry(cacheKey, {
              base64: wav.toString('base64'),
              buffer: wav,
              mimeType: 'audio/wav',
            });
          }
          return;
        }
      } catch (err) {
        const formatted = formatGeminiError(err);
        if (formatted.status === 429) {
          ttsModelCooldownUntil.set(model, Date.now() + TTS_QUOTA_COOLDOWN_MS);
        }
        if (res.headersSent) {
          res.end();
          return;
        }
      }
    }

    if (!res.headersSent) {
      res.status(204).end();
    }
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const lang = req.body?.lang === 'bn' ? 'bn' : 'en';
    const callStyle = req.body?.callStyle === 'clean' ? 'clean' : 'phone';
    const rawPersona = req.body?.assistantId;
    const assistantId =
      rawPersona === 'secondary' || rawPersona === 'tertiary' ? rawPersona : 'primary';
    const voiceGender: 'male' = 'male';
    const text = rawText.slice(0, 600);

    if (!text) {
      res.status(400).json({ error: 'Speech text is required.' });
      return;
    }

    try {
      const generated = await synthesizeSpeechAudio(text, lang, callStyle, assistantId, voiceGender);
      if (!generated) {
        res.json({ fallback: true, reason: 'Speech synthesis temporarily busy.' });
        return;
      }

      res.json({
        audioBase64: generated.base64,
        mimeType: generated.mimeType,
        engine: generated.engine || 'gemini-3.8-flash-tts',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.json({ fallback: true, reason: formatted.message });
    }
  });

  app.post('/api/transcribe', async (req: Request, res: Response) => {
    const rawBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
    const lang = req.body?.lang === 'bn' ? 'bn' : 'en';

    const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '');
    if (!cleanBase64 || cleanBase64.length > 4_000_000) {
      res.status(400).json({ error: 'Valid audio payload is required.' });
      return;
    }

    const mimeType = /^audio\/(webm|mp4|ogg|wav|mpeg|mp3)/i.test(rawMime)
      ? rawMime.split(';')[0].toLowerCase()
      : 'audio/webm';

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({ configured: false, error: 'Transcription unavailable.' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text:
                lang === 'bn'
                  ? 'Transcribe the spoken audio faithfully. If spoken in Bengali, write exact Bengali Unicode script (বাংলা). If spoken in English, write English. Return only the transcript.'
                  : 'Transcribe the spoken audio faithfully in its original language (English or Bengali script). Return only the transcript.',
            },
          ],
        },
      });
      const transcript = response.text?.trim() || '';
      res.json({ transcript });
    } catch (err) {
      const formatted = formatGeminiError(err);
      if (formatted.status === 429 || formatted.status === 503) {
        res.json({ fallback: true, reason: formatted.message });
        return;
      }
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const renderTwimlSpeechNode = async (
    text: string,
    lang: 'bn' | 'en',
    publicBaseUrl: string | null
  ): Promise<string> => {
    const cleanText = text.replace(/\*\*/g, '').replace(/\*/g, '').trim();
    if (publicBaseUrl) {
      try {
        const audio = await Promise.race([
          synthesizeSpeechAudio(cleanText, lang),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5500)),
        ]);
        if (audio) {
          const audioId = storeTwilioAudio(audio.buffer, audio.mimeType);
          return `<Play>${escapeXml(`${publicBaseUrl}/api/twilio/audio/${audioId}`)}</Play>`;
        }
      } catch {
        // Fall through to <Say>
      }
    }
    if (lang === 'bn') {
      return `<Say voice="Google.bn-IN-Standard-A" language="bn-IN">${escapeXml(cleanText)}</Say>`;
    }
    return `<Say voice="alice" language="en-US">${escapeXml(cleanText)}</Say>`;
  };

  app.get('/api/twilio/audio/:audioId', (req: Request, res: Response) => {
    const rawId = req.params.audioId;
    const audioId = typeof rawId === 'string' ? rawId : '';
    if (!/^[a-f0-9]{16,32}$/i.test(audioId)) {
      res.status(404).end();
      return;
    }
    const entry = twilioAudioCache.get(audioId);
    if (!entry || entry.expiresAt <= Date.now()) {
      twilioAudioCache.delete(audioId);
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', entry.mimeType || 'audio/wav');
    res.setHeader('Content-Length', String(entry.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(entry.buffer);
  });

  app.post('/api/twilio/voice', async (req: Request, res: Response) => {
    const lang: 'bn' | 'en' = req.query?.lang === 'en' ? 'en' : 'bn';
    const callerName =
      typeof req.query?.name === 'string' ? req.query.name.trim().slice(0, 60) : '';
    const topic =
      typeof req.query?.topic === 'string' ? req.query.topic.trim().slice(0, 100) : '';
    const fromParam =
      typeof req.query?.from === 'string' && req.query.from.trim()
        ? req.query.from.trim().slice(0, 24)
        : getAppDedicatedPhoneNumber();
    const publicBaseUrl = resolvePublicBaseUrl(req);

    const primaryBn = 'আরিয়ান মাহমুদ';
    const primaryEn = 'Aryan Mahmud';

    const greeting =
      lang === 'bn'
        ? `আসসালামু আলাইকুম${callerName ? ` ${callerName}` : ''}! অ্যাপস-এর চব্বিশ ঘণ্টার নাম্বার ${fromParam} থেকে মোহাম্মদ ইব্রাহিমের অ্যাসিস্ট্যান্ট ${primaryBn} বলছি।${topic ? ` আপনার "${topic}" বিষয়ে কথা বলতে` : ''} সরাসরি বাংলা বা ইংরেজিতে বলুন—অথবা সার্ভিসের জন্য ১, সিভির জন্য ২, অর্ডার সাপোর্টের জন্য ৩ এবং হোয়াটসঅ্যাপ নাম্বারের জন্য ০ চাপুন।`
        : `Hello${callerName ? ` ${callerName}` : ''}! This is ${primaryEn} calling from our app's 24/7 number ${fromParam} for Mohammad Ibrahim's Customer Care desk.${topic ? ` Calling regarding ${topic}.` : ''} Speak naturally in English or Bangla, or press 1 for services, 2 for CV info, 3 for e-commerce support, or 0 for direct contact.`;

    const promptFollowUp =
      lang === 'bn'
        ? 'আমরা আপনার উত্তর শুনতে পাইনি। প্রয়োজনে ০১৭৫২৭৩৬৩১১ হোয়াটসঅ্যাপে যোগাযোগ করুন। ধন্যবাদ।'
        : 'We did not hear a response. Please reach us anytime on WhatsApp at +8801752736311. Goodbye.';

    const speechNode = await renderTwimlSpeechNode(greeting, lang, publicBaseUrl);
    const gatherLang = lang === 'bn' ? 'bn-BD' : 'en-US';
    const actionUrl = `/api/twilio/gather?lang=${lang}&amp;turn=1${topic ? `&amp;topic=${encodeURIComponent(topic)}` : ''}`;

    const twiml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Response>',
      `  <Gather input="speech dtmf" numDigits="1" language="${gatherLang}" speechTimeout="auto" action="${actionUrl}" method="POST">`,
      `    ${speechNode}`,
      '  </Gather>',
      `  <Say voice="${lang === 'bn' ? 'Google.bn-IN-Standard-A' : 'alice'}" language="${lang === 'bn' ? 'bn-IN' : 'en-US'}">${escapeXml(promptFollowUp)}</Say>`,
      '</Response>',
    ].join('\n');

    res.type('text/xml; charset=utf-8').send(twiml);
  });

  app.post('/api/twilio/gather', async (req: Request, res: Response) => {
    const queryLang: 'bn' | 'en' = req.query?.lang === 'en' ? 'en' : 'bn';
    const turn = Math.max(1, Number(req.query?.turn) || 1);
    const topic =
      typeof req.query?.topic === 'string' ? req.query.topic.trim().slice(0, 100) : '';
    const digits =
      typeof req.body?.Digits === 'string' ? req.body.Digits.trim().slice(0, 4) : '';
    const dtmfQuery =
      digits === '1'
        ? queryLang === 'bn'
          ? 'ওয়েবসাইট, গ্রাফিক ডিজাইন ও ভিডিও এডিটিং সার্ভিস ও রেট বলুন'
          : 'Tell me about website, graphic design, video editing services and pricing'
        : digits === '2'
          ? queryLang === 'bn'
            ? 'মোহাম্মদ ইব্রাহিমের সিভি ও ২০১৬ থেকে আইটি অভিজ্ঞতা সম্পর্কে বলুন'
            : 'Tell me about Mohammad Ibrahim CV and IT experience since 2016'
          : digits === '3'
            ? queryLang === 'bn'
              ? 'ই-কমার্স অর্ডার ও সোশ্যাল পেজ মডারেশন সাপোর্ট সম্পর্কে বলুন'
              : 'Tell me about e-commerce order handling and social page support'
            : digits === '4' || digits === '0'
              ? queryLang === 'bn'
                ? 'হোয়াটসঅ্যাপ ও সরাসরি যোগাযোগের নাম্বার দিন'
                : 'Share direct WhatsApp and hotline contact numbers'
              : '';
    const rawSpeechResult =
      typeof req.body?.SpeechResult === 'string' ? req.body.SpeechResult.trim().slice(0, 500) : '';
    const speechResult = rawSpeechResult || dtmfQuery;
    const publicBaseUrl = resolvePublicBaseUrl(req);

    const assistantNames = [
      {
        bn: 'আরিয়ান মাহমুদ',
        en: 'Aryan Mahmud',
      },
      {
        bn: 'তাহমিদ হাসান',
        en: 'Tahmid Hasan',
      },
      {
        bn: 'রায়ান চৌধুরী',
        en: 'Rayan Chowdhury',
      },
    ];
    const persona =
      turn === 3
        ? assistantNames[1]
        : turn === 5
          ? assistantNames[2]
          : assistantNames[0];

    if (!speechResult) {
      const reprompt =
        queryLang === 'bn'
          ? 'দুঃখিত, স্পষ্ট শুনতে পাইনি। অনুগ্রহ করে আবার বলুন।'
          : 'Sorry, I did not catch that clearly. Please go ahead and speak again.';
      const repromptNode = await renderTwimlSpeechNode(reprompt, queryLang, publicBaseUrl);
      const nextAction = `/api/twilio/gather?lang=${queryLang}&amp;turn=${turn + 1}`;
      if (turn >= 4) {
        const goodbye =
          queryLang === 'bn'
            ? 'কল করার জন্য ধন্যবাদ। প্রয়োজনে হোয়াটসঅ্যাপ ০১৭৫২৭৩৬৩১১-এ নক করতে পারেন। আসসালামু আলাইকুম।'
            : 'Thank you for speaking with us. Feel free to reach us on WhatsApp at +8801752736311 anytime. Goodbye.';
        const byeNode = await renderTwimlSpeechNode(goodbye, queryLang, publicBaseUrl);
        res
          .type('text/xml; charset=utf-8')
          .send(`<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  ${byeNode}\n  <Hangup/>\n</Response>`);
        return;
      }
      res.type('text/xml; charset=utf-8').send(
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<Response>',
          `  <Gather input="speech" language="${queryLang === 'bn' ? 'bn-BD' : 'en-US'}" speechTimeout="auto" action="${nextAction}" method="POST">`,
          `    ${repromptNode}`,
          '  </Gather>',
          '</Response>',
        ].join('\n')
      );
      return;
    }

    const replyLang = detectSpeechLanguage(speechResult, queryLang);
    let replyText = buildTwilioFallbackVoiceReply(speechResult, replyLang, persona[replyLang]);

    const ai = createGeminiClient();
    if (ai) {
      try {
        const geminiResp = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `[Reply strictly in: ${replyLang === 'bn' ? 'Bangla' : 'English ONLY'}]\n[Active Assistant: ${persona[replyLang]}]\n[VOICE CALL MODE: Speak naturally in 1-2 clear, concise sentences with NO markdown asterisks, bullet lists, or raw URLs.]\n${speechResult}`,
                  },
                ],
              },
            ],
            config: {
              systemInstruction: getVoiceSystemInstruction(replyLang, persona[replyLang]),
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              maxOutputTokens: 220,
            },
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);
        const aiText = geminiResp?.text?.replace(/\*\*/g, '').replace(/\*/g, '').trim();
        if (aiText && (replyLang === 'bn' || !containsBanglaLetters(aiText))) {
          replyText = aiText;
        }
      } catch {
        // Keep clean rule-based reply so caller is never disconnected
      }
    }

    const replyNode = await renderTwimlSpeechNode(replyText, replyLang, publicBaseUrl);
    const nextAction = `/api/twilio/gather?lang=${replyLang}&amp;turn=${turn + 1}${topic ? `&amp;topic=${encodeURIComponent(topic)}` : ''}`;
    const gatherLang = replyLang === 'bn' ? 'bn-BD' : 'en-US';

    const twiml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Response>',
      `  <Gather input="speech dtmf" numDigits="1" language="${gatherLang}" speechTimeout="auto" action="${nextAction}" method="POST">`,
      `    ${replyNode}`,
      '  </Gather>',
      '</Response>',
    ].join('\n');

    res.type('text/xml; charset=utf-8').send(twiml);
  });

  app.get('/api/callback-requests', (req: Request, res: Response) => {
    const passcode =
      typeof req.query?.passcode === 'string' ? req.query.passcode.trim() : '';
    if (passcode !== 'ibrahim2007') {
      res.status(403).json({ error: 'Invalid owner passcode.' });
      return;
    }

    try {
      const callbackFile = path.join(DATA_DIR, 'callback-requests.json');
      if (!fs.existsSync(callbackFile)) {
        res.json({ requests: [] });
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(callbackFile, 'utf-8'));
      res.json({ requests: Array.isArray(parsed) ? parsed.slice(0, 30) : [] });
    } catch {
      res.json({ requests: [] });
    }
  });

  app.post('/api/callback-request', async (req: Request, res: Response) => {
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 120) : '';
    const lang: 'bn' | 'en' = req.body?.lang === 'bn' ? 'bn' : 'en';

    const { valid, normalized, e164 } = normalizeCallbackPhone(rawPhone);
    if (!valid) {
      res.status(400).json({
        error:
          lang === 'bn'
            ? 'সঠিক মোবাইল নাম্বার প্রদান করুন।'
            : 'Please provide a valid phone number.',
      });
      return;
    }

    const requestId = `cb-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const queuedAt = new Date().toISOString();

    const saveCallbackRecord = (record: Record<string, unknown>) => {
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        const callbackFile = path.join(DATA_DIR, 'callback-requests.json');
        let existing: Array<Record<string, unknown>> = [];
        if (fs.existsSync(callbackFile)) {
          const parsed = JSON.parse(fs.readFileSync(callbackFile, 'utf-8'));
          if (Array.isArray(parsed)) existing = parsed;
        }
        const filtered = existing.filter((item) => item?.id !== record.id);
        fs.writeFileSync(
          callbackFile,
          JSON.stringify([record, ...filtered].slice(0, 50), null, 2),
          'utf-8'
        );
      } catch {
        // Non-fatal file logging fallback
      }
    };

    const fromNumber = getAppDedicatedPhoneNumber();

    saveCallbackRecord({
      id: requestId,
      fromNumber,
      phone: normalized,
      e164Phone: e164,
      name,
      topic,
      lang,
      mode: 'instant-ai-voice',
      pstnPlaced: false,
      queuedAt,
    });

    res.json({
      ok: true,
      id: requestId,
      mode: 'instant-ai-voice',
      pstnPlaced: false,
      pstnMissingConfig: false,
      fromNumber,
      phone: normalized,
      e164Phone: e164,
      queuedAt,
    });
  });

  app.get('/api/meeting-requests', (req: Request, res: Response) => {
    const passcode =
      typeof req.query?.passcode === 'string' ? req.query.passcode.trim() : '';
    if (passcode !== 'ibrahim2007') {
      res.status(403).json({ error: 'Invalid owner passcode.' });
      return;
    }
    try {
      const file = path.join(DATA_DIR, 'meeting-requests.json');
      if (!fs.existsSync(file)) {
        res.json({ requests: [] });
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      res.json({ requests: Array.isArray(parsed) ? parsed.slice(0, 50) : [] });
    } catch {
      res.json({ requests: [] });
    }
  });

  app.post('/api/meeting-request', async (req: Request, res: Response) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : '';
    const organization = typeof req.body?.organization === 'string' ? req.body.organization.trim().slice(0, 120) : '';
    const contact = typeof req.body?.contact === 'string' ? req.body.contact.trim().slice(0, 120) : '';
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 160) : 'Consultation';
    const meetingMode = req.body?.meetingMode === 'offline' ? 'offline' : 'zoom';
    const zoomLink = typeof req.body?.zoomLink === 'string' ? req.body.zoomLink.trim().slice(0, 300) : '';
    const meetingLocation = typeof req.body?.meetingLocation === 'string' ? req.body.meetingLocation.trim().slice(0, 200) : '';
    const date = typeof req.body?.date === 'string' ? req.body.date.trim().slice(0, 32) : '';
    const timeSlot = typeof req.body?.timeSlot === 'string' ? req.body.timeSlot.trim().slice(0, 48) : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 600) : '';
    const lang: 'bn' | 'en' = req.body?.lang === 'bn' ? 'bn' : 'en';
    const clientReceiptId = typeof req.body?.receiptId === 'string' ? req.body.receiptId.trim().slice(0, 40) : '';

    if (!name || !contact || !date || !timeSlot) {
      res.status(400).json({
        error:
          lang === 'bn'
            ? 'নাম, যোগাযোগ, তারিখ এবং সময় নির্বাচন আবশ্যক।'
            : 'Name, contact, date, and time slot are required.',
      });
      return;
    }

    const compactDate = date.replace(/-/g, '').slice(0, 8) || new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const receiptId =
      /^CS-[A-Za-z0-9-]{4,32}$/.test(clientReceiptId)
        ? clientReceiptId
        : `CS-${compactDate}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const issuedAt = new Date().toISOString();

    const record = {
      receiptId,
      issuedAt,
      name,
      organization,
      contact,
      topic,
      meetingMode,
      zoomLink,
      meetingLocation,
      date,
      timeSlot,
      notes,
      lang,
    };

    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const file = path.join(DATA_DIR, 'meeting-requests.json');
      let existing: Array<Record<string, unknown>> = [];
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
        if (Array.isArray(parsed)) existing = parsed;
      }
      const filtered = existing.filter((item) => item?.receiptId !== receiptId);
      fs.writeFileSync(
        file,
        JSON.stringify([record, ...filtered].slice(0, 100), null, 2),
        'utf-8'
      );
    } catch {
      // Non-fatal persistence fallback
    }

    res.json({
      ok: true,
      receiptId,
      issuedAt,
      stored: true,
      whatsappDispatched: false,
      smsDispatched: false,
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portfolio server running at http://localhost:${PORT}`);
  });
}

startServer();
