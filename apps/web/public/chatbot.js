// Kural tabanlı sohbet akışı. DOM'a dokunmaz; ekrana chat-widget.js bağlar.
const DAY_NAMES = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

const QUESTIONS = {
  name: 'Size nasıl hitap edelim? Adınızı ve soyadınızı yazar mısınız?',
  email: 'Size hangi e-posta adresinden ulaşalım?',
  phone: 'Telefon numaranız? (İsteğe bağlı; geçmek için "geç" yazın.)',
  company: 'Hangi firmadan yazıyorsunuz? (İsteğe bağlı; "geç" yazabilirsiniz.)',
  message: 'Nasıl yardımcı olabiliriz? Pompa, vana ya da servis ihtiyacınızı kısaca anlatın.',
  urgent: 'Bu talep acil mi? (evet / hayır)',
  consent:
    'Bilgilerinizin talebinizi yanıtlamak için satış ekibimizle ve CRM sistemimizle paylaşılmasına onay veriyor musunuz? (evet / hayır)',
};
const ORDER = ['name', 'email', 'phone', 'company', 'message', 'urgent', 'consent'];

const YES = /^(evet|e|olur|tamam|onaylıyorum)$/i;
const NO = /^(hayır|hayir|h|istemiyorum)$/i;
const SKIP = /^(geç|gec|-)$/i;
const PRICE = /fiyat|ücret|kaç para|teklif/i;

export function startConversation() {
  return {
    state: { step: 'name', answers: {} },
    reply: `Merhaba, Pelikan Endüstri'ye hoş geldiniz! ${QUESTIONS.name}`,
  };
}

function ask(state, step, prefix = '') {
  return { state: { ...state, step }, reply: `${prefix}${QUESTIONS[step]}`, done: false };
}

export function nextReply(state, rawInput) {
  const input = String(rawInput ?? '').trim();
  if (!input) return ask(state, state.step);
  if (PRICE.test(input) && state.step !== 'message' && !input.includes('@')) {
    return ask(state, state.step, 'Fiyatlarımız ürüne ve adede göre değişiyor; talebinizi bırakırsanız teklif hazırlayalım. ');
  }

  const answers = { ...state.answers };
  switch (state.step) {
    case 'name':
      answers.name = input;
      break;
    case 'email':
      if (!input.includes('@') || !input.includes('.')) return ask(state, 'email', 'Bu e-posta adresi eksik görünüyor. ');
      answers.email = input;
      break;
    case 'phone':
      answers.phone = SKIP.test(input) ? null : input;
      break;
    case 'company':
      answers.company = SKIP.test(input) ? null : input;
      break;
    case 'message':
      answers.message = input;
      break;
    case 'urgent':
    case 'consent':
      if (!YES.test(input) && !NO.test(input)) return ask(state, state.step, 'Lütfen "evet" ya da "hayır" yazın. ');
      answers[state.step] = YES.test(input);
      break;
    default:
      return { state, reply: 'Talebiniz alındı.', done: true };
  }

  const next = ORDER[ORDER.indexOf(state.step) + 1];
  if (next) return ask({ ...state, answers }, next);
  return {
    state: { step: 'done', answers },
    reply: answers.consent
      ? 'Teşekkürler, talebinizi kaydediyorum…'
      : 'Anladım; bilgileriniz yalnız bu talebi yanıtlamak için kullanılacak. Talebinizi kaydediyorum…',
    done: true,
    lead: {
      name: answers.name,
      email: answers.email,
      phone: answers.phone ?? null,
      company: answers.company ?? null,
      message: answers.message,
      urgent: answers.urgent === true,
      consent: answers.consent === true,
    },
  };
}

// Mesai her zaman İstanbul saatiyle (UTC+3); ziyaretçinin tarayıcı saati (getHours) kullanılmaz.
export function closingMessage(now) {
  const istanbul = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const day = istanbul.getUTCDay();
  const hour = istanbul.getUTCHours();
  const weekday = day >= 1 && day <= 5;
  if (weekday && hour >= 9 && hour < 18) {
    return 'Teşekkürler! Talebiniz ekibimize ulaştı; mesai saatlerimiz içindeyiz, kısa sürede size dönüyoruz.';
  }
  const next = new Date(istanbul);
  if (!(weekday && hour < 9)) next.setUTCDate(next.getUTCDate() + 1);
  while (next.getUTCDay() === 0 || next.getUTCDay() === 6) next.setUTCDate(next.getUTCDate() + 1);
  return `Teşekkürler! Talebiniz ekibimize ulaştı. Şu an mesai dışındayız; ekibimiz ${DAY_NAMES[next.getUTCDay()]} 09:00'dan itibaren size dönecek.`;
}
