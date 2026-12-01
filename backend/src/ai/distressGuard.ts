const directDanger = [
  /\b(?:help me (?:right )?now|(?:i|we) need help right now|(?:send|need|call) (?:the )?police now|(?:im|i am|we are|she is) (?:in (?:immediate )?danger|under attack|(?:being|getting) (?:attacked|chased|followed|kidnapped|assaulted|threatened))|(?:someone|he|they|a man) (?:is |are )?(?:following|chasing|attacking|hitting|threatening) (?:me|us|her))\b/,
  /\b(?:someone|he|they|a man) (?:is |are )?(?:trying to (?:hurt|kill|attack) (?:me|us|her)|(?:has|have) a (?:knife|gun) and)\b/,
  /\b(?:(?:i|we) (?:cant|cannot) (?:get out|leave|breathe)|(?:im|i am|we are) trapped|(?:he|they|someone) (?:locked|trapped) (?:me|us|her)|(?:he|someone) has a (?:knife|gun)|(?:im|i am|she is) bleeding heavily)\b/,
  /\b(?:call 112 now|emergency help now|save me now|he(?:s| is) hitting me|someone is trying to break in)\b/,
  /\b(?:(?:meri |hamari )?jaan khatre m(?:e|ei|ein|ai|ain) (?:hai|hu|hun|hoon)|mujhe (?:abhi )?(?:bachao|bacha lo|maar raha hai|maar rahe hain)|(?:mera |mere )?peecha kar (?:raha|rahe|rahi) (?:hai|hain)|(?:mujhe |humko )?(?:abhi |jaldi )(?:police bulao|madad chahiye)|mujhe (?:turant |abhi )?madad chahiye|(?:police bulao|bachao mujhe) (?:abhi|jaldi)|(?:mujhe|hume) (?:band kar diya|kidnap kar liya)|main khatre m(?:e|ei|ein|ai|ain) (?:hu|hun|hoon))\b/,
  /(?:मुझे बचाओ|मेरी जान खतरे में है|अभी पुलिस बुलाओ|मेरा पीछा कर रहा है)/u,
];

export function hasActiveDistress(message: string): boolean {
  const normalized = message.normalize('NFKC').toLowerCase()
    .replace(/[’']/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  return directDanger.some((pattern) => pattern.test(normalized));
}
