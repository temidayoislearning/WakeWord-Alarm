/**
 * What the app itself suggests or says, in every language the natural voices speak: the four ideas
 * for a new alarm, then the end of a nap.
 *
 * These were written for WakeWord and not by the translator, which made nonsense of "Time to get
 * up" in Arabic. They also need no download, so a new alarm speaks another language at once.
 */
const PHRASES: Record<string, readonly [string, string, string, string, string]> = {
  en: ['Good morning! Time to get up', 'Gym time, let’s go', 'Your 9 AM class starts soon', 'Take your medicine', "Nap's over. Time to get up."],
  ar: ['صباح الخير! حان وقت الاستيقاظ', 'حان وقت الرياضة، هيا بنا', 'درسك في الساعة 9 يبدأ قريبًا', 'حان وقت الدواء', 'انتهت القيلولة. حان وقت الاستيقاظ.'],
  bg: ['Добро утро! Време е за ставане', 'Време е за фитнес, хайде', 'Часът ти в 9 започва скоро', 'Вземи си лекарството', 'Дрямката свърши. Време е за ставане.'],
  cs: ['Dobré ráno! Je čas vstávat', 'Čas na posilovnu, jdeme', 'Tvoje hodina v 9 brzy začíná', 'Vezmi si léky', 'Konec šlofíka. Je čas vstávat.'],
  da: ['Godmorgen! Det er tid til at stå op', 'Tid til træning, kom så', 'Din time klokken 9 starter snart', 'Tag din medicin', 'Luren er slut. Det er tid til at stå op.'],
  de: ['Guten Morgen! Zeit aufzustehen', 'Zeit fürs Training, los geht’s', 'Dein Kurs um 9 Uhr beginnt bald', 'Nimm deine Medikamente', 'Das Nickerchen ist vorbei. Zeit aufzustehen.'],
  el: ['Καλημέρα! Ώρα να σηκωθείς', 'Ώρα για γυμναστήριο, πάμε', 'Το μάθημά σου στις 9 ξεκινά σύντομα', 'Πάρε το φάρμακό σου', 'Ο υπνάκος τελείωσε. Ώρα να σηκωθείς.'],
  es: ['¡Buenos días! Es hora de levantarse', 'Hora del gimnasio, ¡vamos!', 'Tu clase de las 9 empieza pronto', 'Toma tu medicina', 'Se acabó la siesta. Es hora de levantarse.'],
  et: ['Tere hommikust! Aeg üles tõusta', 'Aeg trenni minna, lähme', 'Sinu tund algab varsti, kell 9', 'Võta oma ravim', 'Uinak on läbi. Aeg üles tõusta.'],
  fi: ['Huomenta! Aika nousta ylös', 'Aika lähteä salille, mennään', 'Tuntisi alkaa pian, kello 9', 'Ota lääkkeesi', 'Päiväunet ovat ohi. Aika nousta ylös.'],
  fr: ['Bonjour ! C’est l’heure de se lever', 'C’est l’heure du sport, allez !', 'Ton cours de 9 heures commence bientôt', 'Prends ton médicament', 'La sieste est finie. C’est l’heure de se lever.'],
  hi: ['सुप्रभात! उठने का समय हो गया है', 'जिम का समय हो गया, चलो', 'आपकी 9 बजे की क्लास जल्द शुरू होगी', 'अपनी दवा ले लीजिए', 'झपकी पूरी हुई। उठने का समय हो गया है।'],
  hr: ['Dobro jutro! Vrijeme je za ustajanje', 'Vrijeme je za teretanu, idemo', 'Tvoj sat u 9 uskoro počinje', 'Uzmi svoj lijek', 'Drijemanje je gotovo. Vrijeme je za ustajanje.'],
  hu: ['Jó reggelt! Ideje felkelni', 'Irány az edzőterem, gyerünk', 'A 9 órás órád hamarosan kezdődik', 'Vedd be a gyógyszered', 'Vége a szundításnak. Ideje felkelni.'],
  id: ['Selamat pagi! Saatnya bangun', 'Waktunya olahraga, ayo', 'Kelasmu jam 9 segera mulai', 'Minum obatmu', 'Tidur siangnya selesai. Saatnya bangun.'],
  it: ['Buongiorno! È ora di alzarsi', 'È ora della palestra, andiamo', 'La tua lezione delle 9 inizia tra poco', 'Prendi la medicina', 'Il pisolino è finito. È ora di alzarsi.'],
  ja: ['おはようございます！起きる時間です', 'ジムの時間です。行きましょう', '9時の授業がもうすぐ始まります', 'お薬の時間です', 'お昼寝はおしまい。起きる時間です。'],
  ko: ['좋은 아침이에요! 일어날 시간이에요', '운동할 시간이에요. 가요', '9시 수업이 곧 시작해요', '약 먹을 시간이에요', '낮잠은 끝났어요. 일어날 시간이에요.'],
  lt: ['Labas rytas! Laikas keltis', 'Laikas į sporto salę, einam', 'Tavo pamoka netrukus prasidės, 9 valandą', 'Išgerk savo vaistus', 'Pogulis baigėsi. Laikas keltis.'],
  lv: ['Labrīt! Laiks celties', 'Laiks uz sporta zāli, ejam', 'Tava nodarbība drīz sāksies, pulksten 9', 'Iedzer savas zāles', 'Diendusa ir beigusies. Laiks celties.'],
  nl: ['Goedemorgen! Tijd om op te staan', 'Tijd om te sporten, kom op', 'Je les van 9 uur begint zo', 'Neem je medicijnen in', 'Het dutje is voorbij. Tijd om op te staan.'],
  pl: ['Dzień dobry! Czas wstawać', 'Czas na siłownię, ruszamy', 'Twoje zajęcia o 9 zaraz się zaczną', 'Weź swoje lekarstwo', 'Koniec drzemki. Czas wstawać.'],
  pt: ['Bom dia! Hora de levantar', 'Hora da academia, vamos lá', 'Sua aula das 9 começa em breve', 'Tome seu remédio', 'A soneca acabou. Hora de levantar.'],
  ro: ['Bună dimineața! E timpul să te trezești', 'E timpul pentru sală, hai', 'Cursul tău de la 9 începe în curând', 'Ia-ți medicamentul', 'Siesta s-a terminat. E timpul să te trezești.'],
  ru: ['Доброе утро! Пора вставать', 'Пора в спортзал, поехали', 'Твой урок в 9 скоро начнётся', 'Прими лекарство', 'Дневной сон окончен. Пора вставать.'],
  sk: ['Dobré ráno! Je čas vstávať', 'Čas na posilňovňu, ideme', 'Tvoja hodina o 9 sa čoskoro začne', 'Vezmi si lieky', 'Koniec zdriemnutia. Je čas vstávať.'],
  sl: ['Dobro jutro! Čas je, da vstaneš', 'Čas je za telovadbo, gremo', 'Tvoja ura ob 9 se kmalu začne', 'Vzemi svoje zdravilo', 'Konec dremeža. Čas je, da vstaneš.'],
  sv: ['God morgon! Dags att gå upp', 'Dags för gymmet, nu kör vi', 'Din lektion klockan 9 börjar snart', 'Ta din medicin', 'Tuppluren är slut. Dags att gå upp.'],
  tr: ['Günaydın! Kalkma vakti', 'Spor zamanı, hadi', 'Saat 9’daki dersin birazdan başlıyor', 'İlacını al', 'Şekerleme bitti. Kalkma vakti.'],
  uk: ['Доброго ранку! Час вставати', 'Час у спортзал, ходімо', 'Твоє заняття о 9 скоро почнеться', 'Прийми ліки', 'Денний сон закінчено. Час вставати.'],
  vi: ['Chào buổi sáng! Đến giờ dậy rồi', 'Đến giờ tập gym rồi, đi thôi', 'Lớp học lúc 9 giờ của bạn sắp bắt đầu', 'Uống thuốc đi nhé', 'Hết giờ ngủ trưa rồi. Dậy thôi.'],
};
const ENGLISH = PHRASES.en;

export const PHRASE_IDEAS: readonly string[] = ENGLISH.slice(0, 4);
export const NAP_PHRASE = ENGLISH[4];

/** One of the app's own phrases in another language, or null if it isn't one or that language is missing. */
export function ownPhrase(english: string, code: string) {
  const at = ENGLISH.indexOf(english.trim());
  return at < 0 ? null : PHRASES[code]?.[at] ?? null;
}

/** Whether these words are the app's own, so nobody else is to be credited for them. */
export const isOwnPhrase = (words: string, code: string) => !!PHRASES[code]?.includes(words);
