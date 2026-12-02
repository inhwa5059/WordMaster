export type StoryGenre = 'fantasy' | 'adventure' | 'mystery' | 'daily' | 'scifi'
export type StoryDifficulty = 'easy' | 'normal' | 'hard'
export type StoryLength = 'short' | 'normal' | 'long'

export type StoryWordInput = {
  wordId: number
  word: string
  meaning?: string
  partOfSpeech?: string
  examples?: string[]
}

export type StoryGenerationRequest = {
  words: StoryWordInput[]
  language: string
  genre: StoryGenre
  difficulty: StoryDifficulty
  length: StoryLength
}

export type StoryUsedWord = { wordId: number; originalWord: string; usedForm: string; included: boolean }
export type GeneratedStory = { title: string; content: string; usedWords: StoryUsedWord[] }

const genres: Record<StoryGenre, {
  titles: string[]
  opening: string[]
  clue: string[]
  trouble: string[]
  ending: string[]
  object: string
}> = {
  fantasy: {
    titles: ['The Spellbound Storybook', 'The Wizard’s Missing Page', 'The Library of Little Spells'],
    opening: [
      'At the edge of a quiet village stood a library that appeared only when the moon was bright. Mina found its golden door open and stepped inside.',
      'A tiny blue dragon delivered a book to Mina’s doorstep. Its pages were blank, except for a silver map that began to glow in her hands.',
      'Mina followed a trail of floating lights into an old tower. At the top, a friendly wizard asked her to help repair a story spell.',
    ],
    clue: ['A line on the enchanted page read', 'The book revealed its next clue', 'A message shimmered on the old spellbook'],
    trouble: [
      'Suddenly, a gust of wind scattered the glowing pages. The spell would disappear before sunrise unless Mina found the final page.',
      'Then the tower bell rang, and the book began to fade. Mina had only one chance to put the scattered clues in the right order.',
      'A shadow crossed the window. The pages were turning blank, so Mina had to solve the mystery before the last candle went out.',
    ],
    ending: [
      'Mina placed the final page in the book. Warm light filled the room, and the little dragon smiled as the spell worked again.',
      'The clues formed a promise of kindness, not a dangerous spell. Mina read the last line aloud, and every page shone like a star.',
      'At sunrise, the book closed with a happy sigh. Mina returned home knowing that the best magic was the courage to help someone.',
    ],
    object: 'spellbook',
  },
  adventure: {
    titles: ['The Map Beyond the River', 'A Trail Through the Unknown', 'The Island of Hidden Clues'],
    opening: [
      'Jae and Robin found a hand-drawn map beside the harbor. It showed a small island that was missing from every other map.',
      'The two friends packed a compass, a notebook, and some food before setting out for the hills. Somewhere beyond them, an old bridge held a secret.',
      'A message in a bottle led Jae and Robin to a mountain path. They wanted to discover who had left it and why the message mattered.',
    ],
    clue: ['The map offered a new clue', 'A sentence in their notebook pointed the way', 'They found another message that said'],
    trouble: [
      'A storm rolled over the hills, and the path disappeared beneath the rain. The friends had to use what they had learned to find shelter.',
      'At the river, the old bridge was blocked. They could turn back or work together to discover a safer crossing.',
      'Their compass stopped moving near a dark cave. With daylight fading, they needed to decide whether the final clue was worth the risk.',
    ],
    ending: [
      'They followed the last clue to a dry shelter and found a box of letters from an explorer. The journey home felt shorter, because they had solved the mystery together.',
      'The friends found a safe route around the river. On the other side, a bright sign welcomed them to the place marked on the map.',
      'Inside the cave was not treasure but a collection of stories left for future travelers. Jae and Robin added their own note before heading home.',
    ],
    object: 'map',
  },
  mystery: {
    titles: ['The Note in the Empty Room', 'Who Took the Blue Key?', 'The Clue Beneath the Clock'],
    opening: [
      'When the school bell rang, the blue key to the reading room was gone. Hana and Min looked around and noticed a small note under the clock.',
      'A package arrived at the museum with no name on it. Inside was an old photograph and a message asking someone to find the missing frame.',
      'On a quiet afternoon, Detective Lee discovered that a familiar painting had vanished. The room was locked, but a dusty footprint remained.',
    ],
    clue: ['Their notebook contained a sentence that read', 'A note beside the clock offered this clue', 'The next piece of evidence was written as'],
    trouble: [
      'Just as they thought they understood the case, another clue appeared. Someone had noticed them investigating and was trying to confuse the search.',
      'The lights went out before they could compare the evidence. They had to remember every detail and decide which clue was trustworthy.',
      'A loud knock interrupted their discussion. The final clue was about to disappear, and they needed to explain what had happened.',
    ],
    ending: [
      'The clues led them to a harmless mix-up: the key had been placed inside the returned books. They put it back and left a clear note for the next reader.',
      'The footprint belonged to the museum guide, who had moved the painting to keep it safe during repairs. The mystery ended with a laugh and a new label.',
      'Hana noticed that the clock was five minutes slow. The missing key was waiting behind it, exactly where the earlier note had pointed.',
    ],
    object: 'case notebook',
  },
  daily: {
    titles: ['The Recipe in Grandma’s Drawer', 'A Saturday Full of Surprises', 'The Note on the Kitchen Table'],
    opening: [
      'On Saturday morning, Yuna found an old recipe in the kitchen drawer. Grandma said it belonged to the family’s first little bakery.',
      'After school, Daniel noticed a note on the table. His family had left a small plan for a surprise dinner, but one important detail was missing.',
      'Mina was helping at the neighborhood garden when she found a list of jobs. The list had been written years ago by the garden’s first volunteers.',
    ],
    clue: ['A line in the family notebook said', 'The next note on the table read', 'One sentence in the old recipe explained'],
    trouble: [
      'Then the power went out, and the kitchen became quiet. Yuna had to remember the recipe and finish the meal before everyone came home.',
      'A sudden rainstorm changed the afternoon plan. Daniel and his sister had to find a simple way to make the surprise work indoors.',
      'The garden gate would not open, and the tools were inside. Mina asked a neighbor for help and checked the old list one more time.',
    ],
    ending: [
      'Everyone arrived just as the meal was ready. Grandma recognized the recipe and shared the story of the first bakery over dinner.',
      'The family held the surprise dinner by candlelight. It was not the plan they had expected, but everyone agreed it was their coziest evening.',
      'With the neighbor’s help, Mina opened the gate and finished the garden jobs. The group added a new note for the volunteers who would come next.',
    ],
    object: 'notebook',
  },
  scifi: {
    titles: ['The Message from Station Seven', 'A Signal Across the Stars', 'The Robot’s Last Instruction'],
    opening: [
      'In the year 2140, pilot Ara received a quiet signal from an abandoned space station. A small robot there had been waiting for someone to answer.',
      'The crew of the Moon Garden found a silver capsule near their greenhouse. Its screen showed a map and a message from another planet.',
      'One morning, the city’s helpful robot stopped at the same street corner. It was carrying a note that no one could read at first.',
    ],
    clue: ['The ship’s screen displayed a line', 'A message appeared in the robot’s log', 'The next signal contained these words'],
    trouble: [
      'Without warning, the station lost power. Ara had to choose between returning to the ship and using the remaining energy to send one final reply.',
      'A field of space dust covered the navigation screen. The crew worked together to protect the garden and keep the capsule’s signal alive.',
      'The robot began to shut down as the signal weakened. The team had to understand the message before the last battery ran out.',
    ],
    ending: [
      'The reply reached a research team on the other side of the moon. The robot powered down safely, and a new path home appeared on the screen.',
      'The crew sent the capsule back with a friendly answer. A new signal arrived at once, promising that their next meeting would not be so far away.',
      'The message was a set of directions to a safe station. The team followed it together and watched a new star appear on their map.',
    ],
    object: 'ship log',
  },
}

const difficultyFrames: Record<StoryDifficulty, { before: string[]; after: string[] }> = {
  easy: {
    before: ['They read a line in the', 'The next clue was in the', 'They found a sentence in the'],
    after: ['The words helped them take the next step.', 'Now they understood a little more.', 'They kept going together.'],
  },
  normal: {
    before: ['As they searched, they found a sentence in the', 'A new clue appeared in the', 'They carefully read a line from the'],
    after: ['The sentence gave them a useful hint, so they continued with more confidence.', 'That clue changed their plan and brought them closer to an answer.', 'They compared the sentence with what they had seen and moved on.'],
  },
  hard: {
    before: ['While comparing the evidence, they uncovered a sentence in the', 'A carefully hidden clue emerged from the', 'They paused to interpret a puzzling line in the'],
    after: ['Its meaning altered their understanding of the problem, although one important question remained.', 'They considered several possibilities before deciding that the clue supported their next step.', 'The sentence connected two details that had seemed unrelated, giving them a more convincing explanation.'],
  },
}

const extraPassages: Record<StoryGenre, Record<StoryLength, string[]>> = {
  fantasy: {
    short: ['The old shelves creaked softly, as if the library itself were listening.'],
    normal: ['The pages rustled whenever Mina made a thoughtful choice. She learned that the book responded to patience, not haste. The light from its cover reached the floor like a narrow path, and she followed it carefully.', 'A little ink fox appeared beside the desk and watched her work. It never spoke, but each time Mina solved a clue, it wagged its tail and pointed toward the next page.'],
    long: ['The library was full of tiny wonders: a teacup that filled itself, a clock that counted backward, and a ladder that climbed only for polite visitors. Mina took time to notice each one. The more carefully she looked, the less frightening the dark corners seemed.', 'Between clues, Mina rested beside a window and watched the moon move above the rooftops. The wizard had once told her that magic was easier to understand when she listened before acting. She tried to remember that advice whenever the pages began to glow.', 'At last she understood why the book had chosen her. It did not need the strongest person in the village; it needed someone willing to keep trying and to help a friend along the way.'],
  },
  adventure: {
    short: ['They took a moment to check their supplies before moving on.'],
    normal: ['They marked each turn on the map so they could find their way back. The wind grew colder, but their shared plan kept them calm. Along the trail, small signs showed that another traveler had passed there before them.', 'Whenever the path divided, they stopped to compare the map with the landscape. It took longer, but they avoided several unsafe routes and learned to trust one another.'],
    long: ['The trail climbed through pine trees and crossed a stream where smooth stones made a natural bridge. They filled their bottles, checked the weather, and made sure nobody had been left behind. The journey was harder than the map suggested, yet every careful decision helped.', 'At lunchtime they sheltered beneath a rocky ledge. Robin drew the route while Jae sorted the notes they had collected. A pattern began to appear, though neither friend was ready to guess what it meant.', 'The afternoon brought a steep hill and a wide view of the valley. From there, they could finally see how the clues connected. They agreed to finish the journey together and leave a clear map for the next explorers.'],
  },
  mystery: {
    short: ['They wrote down every detail before drawing a conclusion.'],
    normal: ['The investigators kept their voices low and checked each detail twice. A small mark on the page seemed unimportant at first, but it matched a mark near the clock. They added it to their notes rather than making a quick guess.', 'They asked the people nearby what they had seen. Each answer was different, so Hana separated facts from assumptions and looked for the detail everyone had missed.'],
    long: ['The room contained more clues than they first expected. There was dust on the windowsill, a chair turned toward the wall, and a faint line beneath the clock. They recorded each observation before deciding what it might mean.', 'Min compared the times in the notes while Hana examined the room. Their first theory did not fit every detail, so they crossed it out and tried again. That careful work made the answer slower to find, but much more convincing.', 'When they explained the solution, they showed how every clue fit together. The people listening could follow the reasoning and see why the first guess had been wrong. The case ended with everyone feeling safer and a little wiser.'],
  },
  daily: {
    short: ['They shared the work and made room for one another.'],
    normal: ['The family placed the note beside a cup of tea and talked through the plan. Everyone chose one small job, which made the problem feel easier. Soon the kitchen was warm again and the rain outside did not seem so gloomy.', 'They took turns checking the old instructions. Some parts were faded, but a neighbor remembered how the family used to do it and offered a helpful suggestion.'],
    long: ['The afternoon moved slowly as they prepared the room. They cleared the table, found clean plates, and put a favorite song on the radio. Small tasks gave everyone a chance to help, even when they could only stay for a few minutes.', 'While they worked, Grandma told stories about the first time she had tried the recipe. It had not turned out perfectly then, either. The family laughed, and the mistake became part of the story they would remember.', 'By evening, the house smelled wonderful and the guests began to arrive. The plan had changed several times, but nobody minded. They were happy to be together, and they wrote the helpful details down for next time.'],
  },
  scifi: {
    short: ['The crew checked the controls and stayed close to the safe route.'],
    normal: ['The crew watched the screen while the ship crossed the quiet side of the moon. Every instrument gave a different piece of information, so they checked the readings together before acting.', 'A small repair drone followed them through the station. Its blue light blinked whenever it found a safe path, and the team made sure its battery stayed charged.'],
    long: ['Beyond the window, distant stars shone against the dark. The crew moved carefully through the station, checking air levels and saving power whenever possible. Their training helped, but they still needed to communicate clearly about every decision.', 'Ara copied the signal into the ship’s log and compared it with the station map. The pattern appeared only when the crew combined two separate readings. They divided the work and then brought their results together.', 'The journey had taught them that a small machine could carry a message farther than anyone expected. They prepared a reply, checked it twice, and sent it toward the distant signal. Then they set a safe course for home.'],
  },
}

function choose<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length)]
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const irregularWordForms: Record<string, string[]> = {
  bury: ['buried'], hide: ['hid'], draw: ['drew'], shoot: ['shot'], become: ['became'], dig: ['dug'], tooth: ['teeth'],
}

function exampleFor(word: StoryWordInput, random: () => number): { sentence: string; usedForm: string } | null {
  const examples = (word.examples ?? []).filter((example) => typeof example === 'string' && example.trim())
  const candidates = examples.flatMap((sentence) => {
    const forms = [word.word, ...(irregularWordForms[word.word.toLocaleLowerCase()] ?? [])]
    const wordPattern = word.word.toLocaleLowerCase() === 'fountain-pen' ? 'fountain[-\\s]?pen' : forms.map(escapeRegExp).join('|')
    const expression = new RegExp(`\\b(?:${wordPattern})(?:s|es|ed|ing)?\\b`, 'i')
    const match = expression.exec(sentence)
    return match ? [{ sentence: sentence.trim(), usedForm: match[0] }] : []
  })
  return candidates.length ? choose(candidates, random) : null
}

function fallbackExample(word: StoryWordInput): string {
  const meaning = word.meaning?.trim()
  if (meaning) return `The clue used “${word.word}” in a way that matched its meaning, “${meaning}.”`
  return `The word “${word.word}” appeared on the clue, and the friends carefully considered what it could mean.`
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

function wordPassage(word: StoryWordInput, genre: StoryGenre, difficulty: StoryDifficulty, length: StoryLength, random: () => number): { text: string; usedWord: StoryUsedWord } {
  const details = genres[genre]
  const frame = difficultyFrames[difficulty]
  const example = exampleFor(word, random)
  const quotedLine = example?.sentence ?? fallbackExample(word)
  const usedForm = example?.usedForm ?? word.word
  const prefix = choose(frame.before, random).replace('the ', `the ${details.object} `)
  const suffix = choose(frame.after, random)
  return {
    text: length === 'short' ? `A clue on the ${details.object} read: “${quotedLine}”` : `${prefix}: “${quotedLine}” ${suffix}`,
    usedWord: { wordId: word.wordId, originalWord: word.word, usedForm, included: true },
  }
}

/** Creates a complete four-part story using only local templates and vocabulary examples. */
export function generateLocalStory(request: StoryGenerationRequest, random: () => number = Math.random): GeneratedStory {
  if (request.words.length < 3) throw new Error('이야기를 만들려면 단어를 최소 3개 선택해 주세요.')
  const genre = genres[request.genre]
  const orderedWords = shuffle(request.words, random)
  const passages = orderedWords.map((word) => wordPassage(word, request.genre, request.difficulty, request.length, random))
  const storyLines = [choose(genre.opening, random)]
  const firstActCount = Math.max(1, Math.ceil(passages.length / 3))
  const secondActCount = Math.max(1, Math.ceil(passages.length / 3))
  storyLines.push(...passages.slice(0, firstActCount).map((item) => item.text))
  storyLines.push(choose(genre.trouble, random))
  storyLines.push(...passages.slice(firstActCount, firstActCount + secondActCount).map((item) => item.text))
  const remaining = passages.slice(firstActCount + secondActCount)
  if (remaining.length) storyLines.push(...remaining.map((item) => item.text))
  const extras = extraPassages[request.genre][request.length]
  if (request.length === 'long') storyLines.push(...shuffle(extras, random))
  else storyLines.push(choose(extras, random))
  storyLines.push(choose(genre.ending, random))

  const title = choose(genre.titles, random)
  return { title, content: storyLines.join('\n\n'), usedWords: passages.map((item) => item.usedWord) }
}
