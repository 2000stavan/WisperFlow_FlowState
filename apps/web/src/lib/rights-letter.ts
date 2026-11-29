/**
 * The request letter on the "Your rights" page (survey S5), in English, Hindi and Marathi. It asks; it doesn't
 * claim a right the student may not have: the exam body decides, under the guidelines that apply to that exam.
 */

export type LetterLang = 'en' | 'hi' | 'mr';

export type Need = 'time' | 'scribe' | 'own_scribe' | 'computer' | 'ground_floor';

export interface LetterFields {
  name: string;
  roll: string;
  exam: string;
  to: string;
  disability: string;
  needs: Need[];
  date: string;
}

const NEEDS: Record<LetterLang, Record<Need, string>> = {
  en: {
    time: 'compensatory (extra) time',
    scribe: 'a scribe provided by the examination body',
    own_scribe: 'permission to bring my own scribe',
    computer: 'permission to write on a computer with assistive software (a screen reader, or the Lekhak voice scribe)',
    ground_floor: 'a seat on the ground floor or in an accessible room',
  },
  hi: {
    time: 'प्रतिपूरक (अतिरिक्त) समय',
    scribe: 'परीक्षा संस्था द्वारा दिया गया लेखक (स्क्राइब)',
    own_scribe: 'अपना लेखक (स्क्राइब) लाने की अनुमति',
    computer: 'सहायक सॉफ़्टवेयर (स्क्रीन रीडर, या लेखक वॉइस स्क्राइब) वाले कंप्यूटर पर लिखने की अनुमति',
    ground_floor: 'भूतल पर या सुगम्य कमरे में बैठने की व्यवस्था',
  },
  mr: {
    time: 'भरपाई (जादा) वेळ',
    scribe: 'परीक्षा संस्थेने दिलेला लेखनिक (स्क्राइब)',
    own_scribe: 'माझा स्वतःचा लेखनिक (स्क्राइब) आणण्याची परवानगी',
    computer: 'सहाय्यक सॉफ्टवेअर (स्क्रीन रीडर, किंवा लेखक व्हॉइस स्क्राइब) असलेल्या संगणकावर लिहिण्याची परवानगी',
    ground_floor: 'तळमजल्यावर किंवा सुगम्य खोलीत बसण्याची व्यवस्था',
  },
};

const blank = (v: string, lang: LetterLang) => v.trim() || (lang === 'en' ? '________' : '________');

/** The letter as plain paragraphs, ready to show and print. */
export function requestLetter(lang: LetterLang, f: LetterFields): string[] {
  const needs = f.needs.map((n) => NEEDS[lang][n]);
  const list = needs.length ? needs.map((n) => `• ${n}`).join('\n') : '• ________';
  const b = (v: string) => blank(v, lang);
  if (lang === 'hi') {
    return [
      `दिनांक: ${b(f.date)}`,
      `सेवा में,\n${b(f.to)}`,
      `विषय: ${b(f.exam)} में दिव्यांगता के कारण सुविधाओं हेतु अनुरोध`,
      'महोदय/महोदया,',
      `मैं, ${b(f.name)} (रोल/आवेदन संख्या ${b(f.roll)}), ${b(f.disability)} के कारण हाथ से लिखने में कठिनाई का सामना करता/करती हूँ। मेरा अनुरोध है कि भारत सरकार के दिव्यांगजन सशक्तिकरण विभाग (DEPwD) के लिखित परीक्षा संबंधी दिशानिर्देशों और आपकी संस्था के नियमों के अनुसार मुझे निम्नलिखित सुविधाएँ दी जाएँ:`,
      list,
      'सरकारी स्वास्थ्य संस्थान से प्राप्त मेरा चिकित्सा प्रमाणपत्र संलग्न है। आवश्यक हो तो मैं और दस्तावेज़ देने को तैयार हूँ। कृपया अपना निर्णय परीक्षा से पहले बताएँ।',
      `सधन्यवाद,\n${b(f.name)}`,
    ];
  }
  if (lang === 'mr') {
    return [
      `दिनांक: ${b(f.date)}`,
      `प्रति,\n${b(f.to)}`,
      `विषय: ${b(f.exam)} मध्ये दिव्यांगत्वामुळे सुविधांसाठी विनंती`,
      'महोदय/महोदया,',
      `माझे नाव ${b(f.name)} (रोल/अर्ज क्रमांक ${b(f.roll)}) आहे. ${b(f.disability)} मुळे मला हाताने लिहिण्यात अडचण येते. भारत सरकारच्या दिव्यांगजन सक्षमीकरण विभागाच्या (DEPwD) लेखी परीक्षांविषयीच्या मार्गदर्शक सूचना आणि आपल्या संस्थेच्या नियमांनुसार मला पुढील सुविधा द्याव्यात, ही विनंती:`,
      list,
      'शासकीय आरोग्य संस्थेचे माझे वैद्यकीय प्रमाणपत्र सोबत जोडले आहे. आवश्यक असल्यास मी इतर कागदपत्रे देण्यास तयार आहे. कृपया आपला निर्णय परीक्षेपूर्वी कळवावा.',
      `धन्यवाद,\n${b(f.name)}`,
    ];
  }
  return [
    `Date: ${b(f.date)}`,
    `To,\n${b(f.to)}`,
    `Subject: Request for disability accommodations in ${b(f.exam)}`,
    'Dear Sir or Madam,',
    `I, ${b(f.name)} (roll or application number ${b(f.roll)}), have difficulty writing by hand because of ${b(f.disability)}. I request the following, as provided for in the Government of India (DEPwD) guidelines on written examinations for persons with disabilities and your own rules:`,
    list,
    'My medical certificate from a government health institution is attached. I can provide any other document you need. Please let me know your decision before the examination.',
    `Thank you,\n${b(f.name)}`,
  ];
}
