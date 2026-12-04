// Event details supplied by the organisers. Edit this file when plans change.
export const EVENT = {
  name: 'PROTOCOL ZERO: BOOT | HACK | CTF',
  website: 'https://cystar.iitm.ac.in/protocol-zero-boot-hack-ctf/',
  organiser: 'CyStar, IIT Madras',
  partners: 'IIITDM Kancheepuram, VIT-AP University, and Shiv Nadar University, Chennai',
  timeline: [
    ['Mini-CTF', '5–6 December 2026 · Online'],
    ['Bootcamp', '4–8 January 2027 · Online'],
    ['Hackathon', '10 January – 21 February 2027 · Online'],
    ['Final CTF', '12–13 March 2027 · Shiv Nadar University, Chennai'],
  ],
};

export const CATEGORIES = [
  { id: 'registration', label: 'Registration & Eligibility', emoji: '📝', description: 'Registration, eligibility, and participation queries' },
  { id: 'teams', label: 'Team Formation', emoji: '👥', description: 'Team changes and help finding teammates' },
  { id: 'technical', label: 'CTF & Technical Issues', emoji: '🛠️', description: 'Platform access, challenge bugs, and technical problems' },
  { id: 'general', label: 'General Support', emoji: '💬', description: 'Schedule, bootcamp, venue, and other event questions' },
];

export const categoryFor = id => CATEGORIES.find(category => category.id === id);
