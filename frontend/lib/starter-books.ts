/** Well-known books setup offers to rate and to predict. All of them are already in
 *  the research cache, so a tap answers at once and costs nothing to research
 *  (tests/starter-books.test.ts checks). Titles are the cache's own spelling. */
export type StarterBook = { title: string; author: string; genre: string; words: number };

const b = (title: string, author: string, genre: string, words: number): StarterBook => ({ title, author, genre, words });

export const STARTER_BOOKS: StarterBook[] = [
  b("Dune", "Frank Herbert", "Science Fiction (Soft)", 188000),
  b("A Game of Thrones", "George R.R. Martin", "Epic Fantasy", 298000),
  b("The Hobbit", "J.R.R. Tolkien", "Epic Fantasy", 95000),
  b("Crime and Punishment", "Fyodor Dostoevsky", "Russian Literature", 211000),
  b("Project Hail Mary", "Andy Weir", "Science Fiction (Soft)", 120000),
  b("All the Light We Cannot See", "Anthony Doerr", "Historical Fiction", 180000),
  b("Frankenstein", "Mary Shelley", "Gothic Fiction", 72000),
  b("Never Let Me Go", "Kazuo Ishiguro", "Speculative Literary Fiction", 96000),
  b("Yellowface", "R.F. Kuang", "Literary Fiction", 95000),
  b("The Three-Body Problem", "Liu Cixin", "Science Fiction (Hard)", 104000),
  b("The Fellowship of the Ring", "J.R.R. Tolkien", "Epic Fantasy", 177000),
  b("The Name of the Wind", "Patrick Rothfuss", "Epic Fantasy", 259000),
  b("The Way of Kings", "Brandon Sanderson", "Epic Fantasy", 380000),
  b("Assassin's Apprentice", "Robin Hobb", "Epic Fantasy", 157000),
  b("The Poppy War", "R.F. Kuang", "Epic Fantasy", 130000),
  b("Piranesi", "Susanna Clarke", "Literary Fantasy", 90000),
  b("Babel", "R.F. Kuang", "Literary Fantasy", 200000),
  b("Stardust", "Neil Gaiman", "Literary Fantasy", 65000),
  b("Jonathan Strange & Mr Norrell", "Susanna Clarke", "Literary Fantasy", 309000),
  b("Ender's Game", "Orson Scott Card", "Science Fiction (Soft)", 100000),
  b("Red Rising", "Pierce Brown", "Science Fiction (Soft)", 140940),
  b("Ready Player One", "Ernest Cline", "Science Fiction (Soft)", 136500),
  b("The Fifth Season", "N.K. Jemisin", "Science Fiction (Soft)", 105000),
  b("Children of Time", "Adrian Tchaikovsky", "Science Fiction (Hard)", 213000),
  b("A Gentleman in Moscow", "Amor Towles", "Historical Fiction", 132000),
  b("Pillars of the Earth", "Ken Follett", "Historical Fiction", 400000),
  b("Wolf Hall", "Hilary Mantel", "Historical Fiction", 179000),
  b("Beloved", "Toni Morrison", "Literary Fiction", 100000),
  b("The Count of Monte Cristo", "Alexandre Dumas", "Literary Fiction", 464234),
  b("Lolita", "Vladimir Nabokov", "Literary Fiction", 112000),
  b("East of Eden", "John Steinbeck", "Literary Fiction", 225000),
  b("Blood Meridian", "Cormac McCarthy", "Gothic Fiction", 104000),
  b("Anna Karenina", "Leo Tolstoy", "Russian Literature", 349000),
  b("The Master and Margarita", "Mikhail Bulgakov", "Russian Literature", 100000),
  b("Cloud Atlas", "David Mitchell", "Speculative Literary Fiction", 174000),
  b("One Hundred Years of Solitude", "Gabriel Garcia Marquez", "Magical Realism", 144000),
  b("The Stranger", "Albert Camus", "Existentialist Fiction", 36000),
  b("The Odyssey", "Homer", "Classical Epic", 130000),
  b("Neuromancer", "William Gibson", "Cyberpunk", 80000),
  b("Storm Front", "Jim Butcher", "Urban Fantasy", 88000),
  b("Dungeon Crawler Carl", "Matt Dinniman", "Science Fantasy", 100000),
];

/** Starter books in the picked genres first, then the rest, without `used` titles. */
export function suggestBooks(genres: string[], used: string[], count: number): StarterBook[] {
  const taken = new Set(used.map((t) => t.trim().toLowerCase()));
  const free = STARTER_BOOKS.filter((s) => !taken.has(s.title.toLowerCase()));
  // One per picked genre in turn, so the first genre doesn't fill the list.
  const lanes = genres.map((g) => free.filter((s) => s.genre === g));
  const picked: StarterBook[] = [];
  for (let i = 0; lanes.some((l) => i < l.length); i++) {
    for (const l of lanes) if (l[i]) picked.push(l[i]);
  }
  return [...picked, ...free.filter((s) => !picked.includes(s))].slice(0, count);
}
