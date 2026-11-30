/**
 * What the exam page says, in the language of the question being answered (audit A3): Hindi and Marathi
 * as well as English. Editing feedback built in the editor model ("Replaced. …", landmarks) is still English.
 */

export type FeedbackLang = 'en' | 'hi' | 'mr';

/** Hindi or Marathi questions get Hindi or Marathi feedback; every other language gets English. */
export function feedbackLang(questionLang: string | undefined): FeedbackLang {
  if (questionLang?.startsWith('hi')) return 'hi';
  if (questionLang?.startsWith('mr')) return 'mr';
  return 'en';
}

export const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' } as const;

type Table = Record<FeedbackLang, string>;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const MESSAGES = {
  minutesLeft: (n: number): Table =>
    n > 1
      ? { en: `${n} minutes left.`, hi: `${n} मिनट बाकी हैं।`, mr: `${n} मिनिटे बाकी आहेत.` }
      : { en: 'Less than a minute left.', hi: 'एक मिनट से कम समय बाकी है।', mr: 'एका मिनिटापेक्षा कमी वेळ बाकी आहे.' },
  examStarted: (): Table => ({
    en: 'Exam started. Hold the space bar to give a command, or say help while holding it. ',
    hi: 'परीक्षा शुरू। आदेश देने के लिए स्पेस बार दबाए रखिए, या दबाकर मदद कहिए। ',
    mr: 'परीक्षा सुरू. आज्ञा देण्यासाठी स्पेस बार दाबून ठेवा, किंवा दाबून मदत म्हणा. ',
  }),
  paused: (): Table => ({
    en: 'The invigilator has paused your exam. Your time is stopped.',
    hi: 'निरीक्षक ने आपकी परीक्षा रोक दी है। आपका समय रुका हुआ है।',
    mr: 'निरीक्षकांनी तुमची परीक्षा थांबवली आहे. तुमचा वेळ थांबला आहे.',
  }),
  resumed: (): Table => ({ en: 'Your exam has resumed.', hi: 'आपकी परीक्षा फिर से शुरू हो गई है।', mr: 'तुमची परीक्षा पुन्हा सुरू झाली आहे.' }),
  extraTime: (n: number): Table => ({
    en: `The invigilator gave you ${n} more ${plural(n, 'minute', 'minutes')}.`,
    hi: `निरीक्षक ने आपको ${n} मिनट और दिए।`,
    mr: `निरीक्षकांनी तुम्हाला आणखी ${n} मिनिटे दिली.`,
  }),
  announcement: (text: string): Table => ({
    en: `Announcement from the invigilator: ${text}`,
    hi: `निरीक्षक की घोषणा: ${text}`,
    mr: `निरीक्षकांची सूचना: ${text}`,
  }),
  pausedWait: (): Table => ({
    en: 'Your exam is paused. Please wait for the invigilator.',
    hi: 'आपकी परीक्षा रुकी हुई है। कृपया निरीक्षक का इंतज़ार कीजिए।',
    mr: 'तुमची परीक्षा थांबलेली आहे. कृपया निरीक्षकांची वाट पाहा.',
  }),
  couldntHear: (reason: string): Table => ({
    en: `I couldn't hear that clearly (${reason}). Please say it again.`,
    hi: `मैं ठीक से सुन नहीं पाया (${reason})। कृपया फिर से बोलिए।`,
    mr: `मला नीट ऐकू आले नाही (${reason}). कृपया पुन्हा बोला.`,
  }),
  offlineQueued: (): Table => ({
    en: 'No connection to the exam server. Keep speaking: your words are kept and will be written as soon as the connection is back.',
    hi: 'परीक्षा सर्वर से संपर्क नहीं है। बोलते रहिए: आपके शब्द सुरक्षित हैं और कनेक्शन लौटते ही लिख दिए जाएँगे।',
    mr: 'परीक्षा सर्व्हरशी संपर्क नाही. बोलत राहा: तुमचे शब्द जपून ठेवले आहेत आणि कनेक्शन परत आल्यावर लगेच लिहिले जातील.',
  }),
  connectionBack: (n: number): Table => ({
    en: `The connection is back. ${n} ${plural(n, 'recording was', 'recordings were')} written.`,
    hi: `कनेक्शन वापस आ गया। ${n} रिकॉर्डिंग लिख दी गईं।`,
    mr: `कनेक्शन परत आले. ${n} रेकॉर्डिंग लिहिल्या गेल्या.`,
  }),
  lateCommand: (text: string): Table => ({
    en: `A command you gave while offline was not run: ${text}. Please say it again if you still want it.`,
    hi: `ऑफ़लाइन रहते दिया गया आदेश नहीं चलाया गया: ${text}। ज़रूरत हो तो फिर से बोलिए।`,
    mr: `ऑफलाइन असताना दिलेली आज्ञा चालवली नाही: ${text}. हवी असल्यास पुन्हा सांगा.`,
  }),
  wordsToCheck: (n: number, words: string): Table => ({
    en: `${n} ${plural(n, 'word', 'words')} to check: ${words}. Hold the key and say check words, or replace.`,
    hi: `${n} शब्द जाँचने लायक हैं: ${words}।`,
    mr: `${n} शब्द तपासण्यासारखे आहेत: ${words}.`,
  }),
  letMeCheck: (): Table => ({ en: 'Let me check that.', hi: 'एक पल, जाँच रहा हूँ।', mr: 'थोडं थांबा, तपासतो.' }),
  notUnderstood: (reason: string): Table => ({
    en: `Sorry, I couldn't understand that command. ${reason}`,
    hi: `माफ़ कीजिए, वह आदेश समझ नहीं आया। ${reason}`,
    mr: `माफ करा, ती आज्ञा समजली नाही. ${reason}`,
  }),
  nothingToConfirm: (): Table => ({ en: 'There is nothing to confirm.', hi: 'पुष्टि करने के लिए कुछ नहीं है।', mr: 'खात्री करण्यासाठी काही नाही.' }),
  cancelled: (): Table => ({ en: 'Cancelled.', hi: 'रद्द किया।', mr: 'रद्द केले.' }),
  formulaAdded: (): Table => ({ en: 'Formula added.', hi: 'सूत्र जोड़ दिया।', mr: 'सूत्र जोडले.' }),
  nothingToUndo: (): Table => ({ en: 'Nothing to undo.', hi: 'वापस लेने के लिए कुछ नहीं है।', mr: 'पूर्ववत करण्यासारखे काही नाही.' }),
  undone: (): Table => ({ en: 'Undone.', hi: 'वापस ले लिया।', mr: 'पूर्ववत केले.' }),
  submitAsk: (answered: number, total: number): Table => ({
    en: `${answered} of ${total} questions answered. Submit now? Hold the key and say yes, or no.`,
    hi: `${total} में से ${answered} प्रश्नों के उत्तर दिए हैं। अभी जमा करें? बटन दबाकर हाँ या नहीं कहिए।`,
    mr: `${total} पैकी ${answered} प्रश्नांची उत्तरे दिली आहेत. आता सबमिट करायचे? बटण दाबून होय किंवा नाही म्हणा.`,
  }),
  deleteParagraphAsk: (n: number): Table => ({
    en: `Delete this paragraph and its ${n} ${plural(n, 'sentence', 'sentences')}? Hold the key and say yes, or no.`,
    hi: `यह अनुच्छेद और उसके ${n} वाक्य हटाएँ? बटन दबाकर हाँ या नहीं कहिए।`,
    mr: `हा परिच्छेद आणि त्यातील ${n} वाक्ये काढायची? बटण दाबून होय किंवा नाही म्हणा.`,
  }),
  submitted: (): Table => ({
    en: 'Submitted. Your teacher has your answers.',
    hi: 'जमा हो गया। आपके उत्तर शिक्षक तक पहुँच गए हैं।',
    mr: 'सबमिट झाले. तुमची उत्तरे शिक्षकांकडे पोहोचली आहेत.',
  }),
  timeUpSubmitted: (): Table => ({
    en: 'Time is up. Your answers were submitted.',
    hi: 'समय समाप्त। आपके उत्तर जमा कर दिए गए।',
    mr: 'वेळ संपली. तुमची उत्तरे सबमिट केली.',
  }),
  couldNotSubmit: (reason: string): Table => ({
    en: `Could not submit (${reason}). Your work is safe; try again.`,
    hi: `जमा नहीं हो सका (${reason})। आपका काम सुरक्षित है; फिर कोशिश कीजिए।`,
    mr: `सबमिट होऊ शकले नाही (${reason}). तुमचे काम सुरक्षित आहे; पुन्हा प्रयत्न करा.`,
  }),
  /** At the start (audit C2): the shape of the paper, as a sighted student sees it at a glance. */
  paperOverview: (questions: number, marks: number, minutes: number): Table => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const en = [h ? `${h} ${plural(h, 'hour', 'hours')}` : '', m ? `${m} ${plural(m, 'minute', 'minutes')}` : ''].filter(Boolean).join(' ');
    const hi = [h ? `${h} घंटे` : '', m ? `${m} मिनट` : ''].filter(Boolean).join(' ');
    const mr = [h ? `${h} तास` : '', m ? `${m} मिनिटे` : ''].filter(Boolean).join(' ');
    return {
      en: `This paper has ${questions} ${plural(questions, 'question', 'questions')}, ${marks} marks, and ${en}. To hear every question first, hold the key and say read all questions. `,
      hi: `इस पेपर में ${questions} प्रश्न, ${marks} अंक और ${hi} हैं। पहले सारे प्रश्न सुनने के लिए बटन दबाकर कहिए सारे प्रश्न पढ़ो। `,
      mr: `या पेपरमध्ये ${questions} प्रश्न, ${marks} गुण आणि ${mr} आहेत. आधी सगळे प्रश्न ऐकण्यासाठी बटण दाबून म्हणा सगळे प्रश्न वाचा. `,
    };
  },
  /** Survey S11, scribe-assist mode. */
  scribeAsk: (text: string): Table => ({
    en: `The scribe wrote: ${text}. Is that what you said? Hold the key and say yes, or no.`,
    hi: `लेखक ने लिखा: ${text}। क्या आपने यही कहा था? बटन दबाकर हाँ या नहीं कहिए।`,
    mr: `लेखनिकाने लिहिले: ${text}. तुम्ही हेच म्हणालात का? बटण दाबून हो किंवा नाही म्हणा.`,
  }),
  scribeAdded: (): Table => ({ en: 'Added to your answer.', hi: 'आपके उत्तर में जोड़ दिया।', mr: 'तुमच्या उत्तरात जोडले.' }),
  scribeNeedsVoice: (): Table => ({
    en: 'Only the student can confirm. Hold the key and say yes, in your own voice.',
    hi: 'केवल विद्यार्थी पुष्टि कर सकता है। बटन दबाकर अपनी आवाज़ में हाँ कहिए।',
    mr: 'फक्त विद्यार्थीच खात्री करू शकतो. बटण दाबून स्वतःच्या आवाजात हो म्हणा.',
  }),
  /** Survey S3. */
  rewriteAsk: (n: number): Table => ({
    en: `Say the new sentence ${n} now. Hold the key and say cancel to keep it.`,
    hi: `अब नया वाक्य ${n} बोलिए। रखना हो तो बटन दबाकर रद्द कहिए।`,
    mr: `आता नवीन वाक्य ${n} बोला. ठेवायचे असल्यास बटण दाबून रद्द म्हणा.`,
  }),
  rewritten: (n: number): Table => ({ en: `Sentence ${n} rewritten.`, hi: `वाक्य ${n} फिर से लिखा गया।`, mr: `वाक्य ${n} पुन्हा लिहिले.` }),
  noSuchSentence: (): Table => ({
    en: 'There is no such sentence in this paragraph.',
    hi: 'इस अनुच्छेद में ऐसा कोई वाक्य नहीं है।',
    mr: 'या परिच्छेदात असे वाक्य नाही.',
  }),
  rewriteWaiting: (n: number): Table => ({
    en: `I'm waiting for the new sentence ${n}. Say it, or hold the key and say cancel.`,
    hi: `मैं नए वाक्य ${n} का इंतज़ार कर रहा हूँ। बोलिए, या बटन दबाकर रद्द कहिए।`,
    mr: `मी नवीन वाक्य ${n} ची वाट पाहत आहे. बोला, किंवा बटण दाबून रद्द म्हणा.`,
  }),
  /** Survey S2. */
  noFlagged: (): Table => ({
    en: 'No words are flagged. Say check words to look for misheard words.',
    hi: 'कोई शब्द चिह्नित नहीं है। गलत सुने शब्द खोजने के लिए जाँचो शब्द कहिए।',
    mr: 'कोणताही शब्द चिन्हांकित नाही. चुकीचे ऐकलेले शब्द शोधण्यासाठी शब्द तपासा म्हणा.',
  }),
  flaggedIntro: (n: number): Table => ({
    en: `${n} flagged ${plural(n, 'word', 'words')}.`,
    hi: `${n} चिह्नित शब्द।`,
    mr: `${n} चिन्हांकित शब्द.`,
  }),
  flaggedWord: (word: string, sentence: number, text: string): Table => ({
    en: `${word}, in sentence ${sentence}: ${text}`,
    hi: `${word}, वाक्य ${sentence} में: ${text}`,
    mr: `${word}, वाक्य ${sentence} मध्ये: ${text}`,
  }),
  flaggedHow: (): Table => ({
    en: 'To fix one, say replace, the word, with the right word.',
    hi: 'सुधारने के लिए कहिए: गलत शब्द की जगह सही शब्द लिखो।',
    mr: 'दुरुस्त करण्यासाठी म्हणा: चुकीच्या शब्दाऐवजी योग्य शब्द लिहा.',
  }),
  nothingToRepeat: (): Table => ({ en: 'Nothing to repeat yet.', hi: 'अभी दोहराने के लिए कुछ नहीं है।', mr: 'अजून पुन्हा सांगण्यासारखे काही नाही.' }),
  /** Survey S7: going through a formula part by part. The formula's own words are English, like its read-back. */
  walkStart: (n: number): Table => ({
    en: `This formula has ${n} parts. Say next, previous, inside, out, or stop.`,
    hi: `इस सूत्र के ${n} भाग हैं। अगला, पिछला, अंदर, बाहर या बस कहिए।`,
    mr: `या सूत्राचे ${n} भाग आहेत. पुढचा, मागचा, आत, बाहेर किंवा थांबा म्हणा.`,
  }),
  walkPart: (n: number, of: number): Table => ({ en: `Part ${n} of ${of}`, hi: `भाग ${n}, ${of} में से`, mr: `भाग ${n}, ${of} पैकी` }),
  walkFraction: (): Table => ({ en: 'The fraction', hi: 'भिन्न', mr: 'अपूर्णांक' }),
  walkNumerator: (): Table => ({ en: 'The numerator', hi: 'अंश', mr: 'अंश' }),
  walkDenominator: (): Table => ({ en: 'The denominator', hi: 'हर', mr: 'छेद' }),
  walkRoot: (): Table => ({ en: 'The root', hi: 'मूल', mr: 'मूळ' }),
  walkInside: (): Table => ({ en: 'Under the root', hi: 'मूल के अंदर', mr: 'मुळाखाली' }),
  walkRootIndex: (): Table => ({ en: 'The root index', hi: 'मूल का घातांक', mr: 'मुळाचा घातांक' }),
  walkPower: (): Table => ({ en: 'The power', hi: 'घात', mr: 'घात' }),
  walkSubscript: (): Table => ({ en: 'The subscript', hi: 'पादांक', mr: 'पादांक' }),
  walkBrackets: (): Table => ({ en: 'Inside the brackets', hi: 'कोष्ठक के अंदर', mr: 'कंसात' }),
  walkUnreadable: (): Table => ({
    en: "a part I can't read out exactly",
    hi: 'एक भाग जिसे मैं ठीक से नहीं पढ़ सकता',
    mr: 'एक भाग जो मी नेमका वाचू शकत नाही',
  }),
  walkHasInside: (): Table => ({
    en: 'It has parts inside: say inside.',
    hi: 'इसके अंदर भाग हैं: अंदर कहिए।',
    mr: 'याच्या आत भाग आहेत: आत म्हणा.',
  }),
  walkLast: (): Table => ({
    en: 'That is the last part here. Say previous, out, or stop.',
    hi: 'यह यहाँ का आखिरी भाग है। पिछला, बाहर या बस कहिए।',
    mr: 'हा इथला शेवटचा भाग आहे. मागचा, बाहेर किंवा थांबा म्हणा.',
  }),
  walkFirst: (): Table => ({
    en: 'This is the first part here. Say next, out, or stop.',
    hi: 'यह यहाँ का पहला भाग है। अगला, बाहर या बस कहिए।',
    mr: 'हा इथला पहिला भाग आहे. पुढचा, बाहेर किंवा थांबा म्हणा.',
  }),
  walkNothingInside: (): Table => ({
    en: 'This part has nothing inside. Say next, previous, out, or stop.',
    hi: 'इस भाग के अंदर कुछ नहीं है। अगला, पिछला, बाहर या बस कहिए।',
    mr: 'या भागाच्या आत काही नाही. पुढचा, मागचा, बाहेर किंवा थांबा म्हणा.',
  }),
  walkTop: (): Table => ({
    en: 'You are at the top of the formula. Say next, previous, inside, or stop.',
    hi: 'आप सूत्र के सबसे ऊपर हैं। अगला, पिछला, अंदर या बस कहिए।',
    mr: 'तुम्ही सूत्राच्या सर्वात वर आहात. पुढचा, मागचा, आत किंवा थांबा म्हणा.',
  }),
  walkWhole: (words: string): Table => ({
    en: `This formula has only one part: ${words}.`,
    hi: `इस सूत्र का एक ही भाग है: ${words}।`,
    mr: `या सूत्राचा एकच भाग आहे: ${words}.`,
  }),
  walkStopped: (): Table => ({ en: 'Finished with the formula.', hi: 'सूत्र पढ़ना बंद किया।', mr: 'सूत्र वाचणे थांबवले.' }),
  walkNoFormula: (): Table => ({
    en: 'There is no formula in this answer yet.',
    hi: 'इस उत्तर में अभी कोई सूत्र नहीं है।',
    mr: 'या उत्तरात अजून सूत्र नाही.',
  }),
  walkCannot: (): Table => ({
    en: "I can't take this formula apart. Say read my answer to hear it whole.",
    hi: 'मैं इस सूत्र को भागों में नहीं बाँट सकता। पूरा सुनने के लिए मेरा उत्तर पढ़ो कहिए।',
    mr: 'मी हे सूत्र भागांत विभागू शकत नाही. पूर्ण ऐकण्यासाठी माझे उत्तर वाचा म्हणा.',
  }),
} satisfies Record<string, (...args: never[]) => Table>;

export type MessageKey = keyof typeof MESSAGES;
