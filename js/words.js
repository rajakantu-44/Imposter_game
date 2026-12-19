export const WORDS={
  Food:['Pizza','Sushi','Tacos','Pancakes','Ramen','Popcorn','Lasagna','Mango','Dumplings','Brownie','Avocado','Croissant'],
  Animals:['Octopus','Penguin','Fox','Giraffe','Dolphin','Hedgehog','Eagle','Chameleon','Otter','Peacock','Koala','Crocodile'],
  Countries:['Japan','Brazil','Iceland','Egypt','New Zealand','Morocco','Canada','India','Norway','Mexico','Kenya','Portugal'],
  Cities:['Tokyo','Paris','Mumbai','New York','Reykjavik','Cairo','Lisbon','Seoul','Vancouver','Jaipur','Melbourne','Nairobi'],
  Movies:['Jaws','The Matrix','Titanic','Finding Nemo','The Lion King','Parasite','Inception','Home Alone','Interstellar','Toy Story'],
  Sports:['Basketball','Tennis','Cricket','Skateboarding','Fencing','Surfing','Badminton','Archery','Volleyball','Boxing'],
  Technology:['Smartphone','Drone','Robot','Virtual reality','Satellite','3D printer','Headphones','Laptop','Telescope','Game controller'],
  Objects:['Umbrella','Hourglass','Suitcase','Candle','Compass','Snow globe','Key','Backpack','Binoculars','Alarm clock'],
  Professions:['Chef','Architect','Pilot','Detective','Florist','Astronaut','Librarian','Photographer','Dentist','Cartographer'],
  'Famous personalities':['Frida Kahlo','Albert Einstein','Serena Williams','David Attenborough','Beyoncé','Leonardo da Vinci','Marie Curie','Usain Bolt','Taylor Swift','Charlie Chaplin']
};
export function categories(){return Object.keys(WORDS)}
export function chooseWord(category='all',previous=''){
  let pool=category==='all'?Object.entries(WORDS).flatMap(([c,words])=>words.map(word=>({category:c,word}))):(WORDS[category]||Object.values(WORDS).flat()).map(word=>({category,word}));
  let choices=pool.filter(x=>x.word.toLowerCase()!==String(previous).toLowerCase());
  if(!choices.length)choices=pool;
  return choices[Math.floor(Math.random()*choices.length)];
}
