// Builds src/data/commonDishes.json from USDA FoodData Central (public domain, CC0). Nutrition values are looked up or added up, never typed.
// Download "FNDDS" and "SR Legacy" as JSON from https://fdc.nal.usda.gov/download-datasets, then:
//   node scripts/make-common-dishes.mjs <surveyDownload.json> <SR legacy.json>
// Written here, as estimates: names, search words, usual portions, and for dishes USDA lacks (or lists in a very different American version) a typical recipe for one portion.
import { readFileSync, writeFileSync } from 'node:fs';

/** Name used in the recipes below: USDA food ID. */
const INGREDIENTS = {
  // USDA's own paneer entry has several times the carbohydrates of real paneer. Fresh whole-milk mozzarella is the closest match; it is salted, so paneer recipes add less salt.
  milk: 171265, curd: 171284, cream: 170859, condensed: 171275, paneer: 170845, cheese: 171290, butter: 173410, ghee: 171314, oil: 171411, sugar: 169655, jaggery: 168833,
  maida: 169761, atta: 168893, besan: 174288, riceflour: 169714, suji: 168933, rice: 169756, cookedrice: 169757, sabudana: 169717, noodles: 168927, instantnoodles: 171177, puffedrice: 173912, bread: 174924, bun: 172796,
  toor: 172436, masoor: 172420, moong: 174256, urad: 174259, rajma: 175194, chickpeas: 173757,
  potato: 170440, onion: 170000, tomato: 170457, peas: 170419, cauliflower: 169986, okra: 169260, eggplant: 169228, beans: 169961, lauki: 169232, cabbage: 169975, carrot: 170393, capsicum: 170427, spinach: 168462, cucumber: 169225,
  chicken: 171067, goat: 175303, egg: 171287, fish: 171952, peanuts: 173806, cashew: 170162, coconut: 170169, tamarind: 167763, ketchup: 168556, soysauce: 174277, garlic: 169230, salt: 173468,
};
const DRINK = 'Beverages', TIFFIN = 'Ready to eat', SNACK = 'Snacks & namkeen', RICE = 'Grains & rice', ROTI = 'Roti & breads', DAL = 'Dal & pulses', VEG = 'Vegetables', MEAT = 'Eggs, meat & fish', SWEET = 'Sweets & mithai', DAIRY = 'Dairy';
// [category, id, name, other search words, portion, source]
// portion: "<count> <piece name> <weight> g|ml"; source: a USDA survey food ID, or a recipe in grams for that portion. The portion weight is the cooked weight, including water.
const LIST = [
  [DRINK, 'chai-cutting', 'Chai, cutting (roadside)', 'tea chaha chaay masala adrak ginger tapri stall', '1 glass 100 ml', 'milk 50, sugar 8'],
  [DRINK, 'chai', 'Chai, home cup', 'tea chaha chaay masala adrak ginger milk', '1 cup 150 ml', 'milk 75, sugar 8'],
  [DRINK, 'chai-no-sugar', 'Chai without sugar', 'tea chaha chaay sugarfree sugarless milk', '1 cup 150 ml', 'milk 75'],
  [DRINK, 'irani-chai', 'Irani chai', 'tea chaha chaay hyderabadi dum', '1 cup 120 ml', 'milk 80, condensed 12, sugar 8'],
  [DRINK, 'black-tea', 'Black tea without sugar', 'chai kali lemon tea', '1 cup 150 ml', 2710488],
  [DRINK, 'green-tea', 'Green tea', 'chai', '1 cup 150 ml', 2710490],
  [DRINK, 'filter-coffee', 'Filter coffee', 'kaapi south indian milk coffee', '1 cup 120 ml', 'milk 80, sugar 8'],
  [DRINK, 'cold-coffee', 'Cold coffee', 'iced', '1 glass 250 ml', 'milk 200, sugar 16'],
  [DRINK, 'black-coffee', 'Black coffee without sugar', 'americano', '1 cup 150 ml', 2710375],
  [DRINK, 'lassi', 'Lassi, sweet', 'meethi', '1 glass 250 ml', 'curd 180, sugar 20'],
  [DRINK, 'chaas', 'Chaas (Buttermilk)', 'chaach mattha masala salted', '1 glass 250 ml', 'curd 70, salt 1'],
  [DRINK, 'nimbu-pani', 'Nimbu pani, sweet', 'lemonade lime lemon water shikanji', '1 glass 250 ml', 'sugar 20, salt 0.5'],
  [DRINK, 'milk', 'Milk, plain (Doodh)', 'dudh', '1 glass 200 ml', 'milk 206'],
  [TIFFIN, 'idli', 'Idli', 'idly rava', '2 idli 76 g', 2708346],
  [TIFFIN, 'dosa', 'Dosa, plain', 'dosai sada', '1 dosa 80 g', 2708347],
  [TIFFIN, 'masala-dosa', 'Masala dosa', 'dosai aloo', '1 dosa 200 g', 2709129],
  [TIFFIN, 'uttapam', 'Uttapam', 'uthappam onion', '1 uttapam 150 g', 'rice 45, urad 15, onion 25, tomato 15, oil 6, salt 1'],
  [TIFFIN, 'medu-vada', 'Medu vada', 'vadai wada urad', '1 vada 50 g', 2709130],
  [TIFFIN, 'upma', 'Upma', 'uppma rava suji', '1 bowl 200 g', 2709128],
  [TIFFIN, 'sambar', 'Sambar', 'sambhar', '1 bowl 150 g', 2707430],
  [TIFFIN, 'coconut-chutney', 'Coconut chutney', 'nariyal', '1 portion 40 g', 'coconut 20, besan 3, oil 2, salt 0.4'],
  [TIFFIN, 'poha', 'Poha', 'pohe aval flattened rice kanda', '1 plate 200 g', 'rice 60, onion 30, peanuts 8, potato 25, oil 8, salt 1.5'],
  [TIFFIN, 'sabudana-khichdi', 'Sabudana khichdi', 'sago', '1 plate 200 g', 'sabudana 65, peanuts 20, potato 50, oil 10, salt 1'],
  [TIFFIN, 'besan-chilla', 'Besan chilla', 'cheela', '1 chilla 90 g', 'besan 35, onion 15, tomato 10, oil 5, salt 0.7'],
  [TIFFIN, 'pongal', 'Ven pongal', 'khara', '1 bowl 200 g', 'rice 35, moong 15, ghee 10, cashew 4, salt 1.2'],
  [TIFFIN, 'momos-veg', 'Momos, veg steamed', 'momo dumpling dimsum vegetable', '6 momo 150 g', 2708344],
  [TIFFIN, 'momos-chicken', 'Momos, chicken steamed', 'momo dumpling dimsum', '6 momo 150 g', 2708708],
  [TIFFIN, 'momos-veg-fried', 'Momos, veg fried', 'momo dumpling vegetable', '6 momo 150 g', 'maida 42, cabbage 45, carrot 20, onion 15, oil 12, salt 1.2'],
  [TIFFIN, 'momos-chicken-fried', 'Momos, chicken fried', 'momo dumpling', '6 momo 150 g', 2708705],
  [TIFFIN, 'hakka-noodles-veg', 'Veg hakka noodles', 'chowmein chow mein vegetable chinese', '1 plate 330 g', 'noodles 80, oil 14, cabbage 50, onion 30, carrot 30, capsicum 25, soysauce 10, salt 1'],
  [TIFFIN, 'hakka-noodles-egg', 'Egg hakka noodles', 'chowmein chow mein anda chinese', '1 plate 350 g', 'noodles 80, egg 50, oil 14, cabbage 40, onion 30, carrot 20, capsicum 20, soysauce 10, salt 1'],
  [TIFFIN, 'hakka-noodles-chicken', 'Chicken hakka noodles', 'chowmein chow mein chinese', '1 plate 360 g', 'noodles 80, chicken 70, oil 14, cabbage 40, onion 30, carrot 20, capsicum 20, soysauce 10, salt 1'],
  [TIFFIN, 'fried-rice-veg', 'Veg fried rice', 'vegetable chinese', '1 plate 300 g', 2708951],
  [TIFFIN, 'fried-rice-egg', 'Egg fried rice', 'anda chinese', '1 plate 300 g', 'rice 75, egg 50, oil 14, cabbage 20, onion 20, carrot 20, beans 15, soysauce 8, salt 1'],
  [TIFFIN, 'fried-rice-chicken', 'Chicken fried rice', 'chinese', '1 plate 300 g', 2708953],
  [TIFFIN, 'gobi-manchurian', 'Gobi manchurian', 'gobhi cauliflower veg chinese', '1 plate 220 g', 'cauliflower 130, maida 30, oil 20, onion 25, capsicum 20, soysauce 10, ketchup 15, salt 0.5'],
  [TIFFIN, 'chilli-chicken', 'Chilli chicken', 'chili chinese', '1 plate 220 g', 'chicken 160, maida 20, oil 18, onion 30, capsicum 30, soysauce 12, ketchup 10'],
  [TIFFIN, 'spring-roll', 'Spring roll, veg', 'vegetable chinese', '2 roll 128 g', 2708700],
  [TIFFIN, 'pav-bhaji', 'Pav bhaji', 'pao', '1 plate 350 g', 'bun 80, potato 110, peas 20, cauliflower 30, tomato 60, onion 30, capsicum 20, butter 22, salt 1.5'],
  [TIFFIN, 'veg-sandwich', 'Veg sandwich', 'vegetable bombay', '1 sandwich 165 g', 2709132],
  [TIFFIN, 'veg-burger', 'Veg burger', 'aloo tikki', '1 burger 165 g', 'bun 55, potato 60, maida 8, oil 10, cabbage 12, onion 12, ketchup 10, salt 0.6'],
  [TIFFIN, 'chicken-burger', 'Chicken burger, crispy', 'fried zinger sandwich', '1 burger 140 g', 2707003],
  [TIFFIN, 'chicken-burger-grilled', 'Chicken burger, grilled', 'sandwich', '1 burger 140 g', 2707005],
  [TIFFIN, 'instant-noodles', 'Instant noodles, masala', 'maggi maggie magi ramen 2 minute', '1 pack 250 g', 'instantnoodles 70'],
  [TIFFIN, 'pizza', 'Cheese pizza', 'margherita', '1 slice 86 g', 2708616],
  [TIFFIN, 'egg-roll', 'Egg roll', 'kathi kaathi anda frankie', '1 roll 170 g', 'maida 55, egg 50, oil 14, onion 25, cucumber 15, ketchup 10, salt 0.8'],
  [TIFFIN, 'chicken-roll', 'Chicken roll', 'kathi kaathi frankie', '1 roll 200 g', 'maida 55, chicken 75, oil 15, onion 30, ketchup 10, salt 1'],
  [TIFFIN, 'paneer-roll', 'Paneer roll', 'kathi kaathi frankie', '1 roll 190 g', 'maida 55, paneer 50, oil 13, onion 30, capsicum 20, ketchup 10, salt 0.5'],
  [TIFFIN, 'chole-bhature', 'Chole bhature', 'chhole chana bhatura', '1 plate 380 g', 'maida 90, curd 15, oil 32, chickpeas 110, onion 30, tomato 40, salt 2'],
  [SNACK, 'samosa', 'Samosa', 'aloo singara', '1 samosa 80 g', 2708730],
  [SNACK, 'vada-pav', 'Vada pav', 'wada pao batata', '1 vada pav 135 g', 'bun 45, potato 60, besan 14, oil 10, peanuts 3, salt 0.8'],
  [SNACK, 'kachori', 'Kachori', 'kachodi pyaz dal', '1 kachori 65 g', 'maida 28, moong 8, oil 14, salt 0.5'],
  [SNACK, 'pakora', 'Pakora, onion', 'pakoda bhajiya bhaji pyaz', '6 pakora 90 g', 'besan 32, onion 40, oil 12, salt 0.8'],
  [SNACK, 'bread-pakora', 'Bread pakora', 'pakoda', '1 piece 120 g', 'bread 40, besan 22, potato 35, oil 13, salt 0.8'],
  [SNACK, 'pani-puri', 'Pani puri', 'golgappa gol gappe puchka phuchka', '6 puri 160 g', 'suji 25, oil 9, potato 40, chickpeas 15, tamarind 5, sugar 3, salt 1.5'],
  [SNACK, 'bhel-puri', 'Bhel puri', 'jhalmuri', '1 plate 160 g', 'puffedrice 25, besan 15, oil 9, potato 35, onion 25, tomato 20, tamarind 8, jaggery 8, salt 1'],
  [SNACK, 'dahi-puri', 'Dahi puri', 'sev chaat papdi', '6 puri 200 g', 'suji 25, oil 12, besan 6, potato 45, curd 70, tamarind 6, jaggery 8, salt 1'],
  [SNACK, 'aloo-tikki', 'Aloo tikki', 'potato patty chaat', '2 tikki 130 g', 'potato 110, riceflour 8, oil 12, salt 1'],
  [SNACK, 'dhokla', 'Dhokla', 'khaman', '4 piece 120 g', 'besan 38, sugar 5, oil 5, curd 15, salt 1'],
  [SNACK, 'french-fries', 'French fries', 'finger chips', '1 portion 110 g', 2709457],
  [SNACK, 'papad', 'Papad, roasted', 'papadum', '1 papad 9 g', 2707429],
  [ROTI, 'roti', 'Roti (Chapati)', 'phulka chapatti', '1 roti 40 g', 2707713],
  [ROTI, 'naan', 'Naan', 'nan butter tandoori', '1 naan 90 g', 2707613],
  [ROTI, 'tandoori-roti', 'Tandoori roti', '', '1 roti 65 g', 'atta 50, salt 0.4'],
  [ROTI, 'paratha', 'Paratha, plain', 'parantha parotha', '1 paratha 70 g', 2707715],
  [ROTI, 'aloo-paratha', 'Aloo paratha', 'parantha potato stuffed', '1 paratha 125 g', 'atta 45, potato 50, oil 8, salt 0.8'],
  [ROTI, 'paneer-paratha', 'Paneer paratha', 'parantha stuffed', '1 paratha 120 g', 'atta 45, paneer 40, oil 8, salt 0.4'],
  [ROTI, 'thepla', 'Thepla (Methi)', '', '2 thepla 70 g', 'atta 42, curd 8, oil 7, salt 0.7'],
  [ROTI, 'puri', 'Puri', 'poori', '2 puri 50 g', 2707714],
  [RICE, 'rice', 'Steamed rice (Chawal)', 'plain boiled white bhat', '1 bowl 150 g', 'cookedrice 150'],
  [RICE, 'jeera-rice', 'Jeera rice', 'cumin', '1 bowl 150 g', 'rice 50, ghee 6, salt 0.7'],
  [RICE, 'curd-rice', 'Curd rice', 'dahi thayir sadam', '1 bowl 220 g', 'rice 40, curd 100, oil 3, salt 1'],
  [RICE, 'lemon-rice', 'Lemon rice', 'chitranna nimbu', '1 bowl 180 g', 'rice 55, oil 8, peanuts 8, salt 1'],
  [RICE, 'veg-pulao', 'Veg pulao', 'pulav vegetable', '1 plate 250 g', 'rice 65, oil 9, peas 20, carrot 20, beans 15, onion 25, salt 1.2'],
  [RICE, 'veg-biryani', 'Veg biryani', 'biriyani vegetable', '1 plate 350 g', 'rice 85, oil 16, potato 40, carrot 25, peas 20, beans 20, onion 40, curd 25, salt 2'],
  [RICE, 'chicken-biryani', 'Chicken biryani', 'biriyani', '1 plate 380 g', 'rice 85, chicken 130, oil 17, onion 45, curd 30, salt 2.2'],
  [RICE, 'mutton-biryani', 'Mutton biryani', 'biriyani goat lamb', '1 plate 380 g', 'rice 85, goat 140, oil 20, onion 45, curd 30, salt 2.2'],
  [RICE, 'egg-biryani', 'Egg biryani', 'biriyani anda', '1 plate 360 g', 'rice 85, egg 100, oil 16, onion 45, curd 30, salt 2'],
  [RICE, 'khichdi', 'Khichdi, moong dal', 'khichri', '1 bowl 250 g', 'rice 35, moong 20, ghee 6, salt 1.2'],
  [DAL, 'dal-tadka', 'Dal tadka', 'daal fry toor arhar yellow', '1 bowl 200 g', 'toor 35, onion 15, tomato 20, ghee 7, salt 1.2'],
  [DAL, 'dal-makhani', 'Dal makhani', 'daal black urad', '1 bowl 200 g', 'urad 32, rajma 15, butter 9, cream 12, tomato 40, onion 15, salt 1.3'],
  [DAL, 'masoor-dal', 'Masoor dal', 'daal red lentil', '1 bowl 200 g', 'masoor 35, onion 15, tomato 20, oil 5, salt 1.2'],
  [DAL, 'rajma', 'Rajma', 'rajmah kidney bean curry', '1 bowl 200 g', 'rajma 100, onion 30, tomato 45, oil 8, salt 1.3'],
  [DAL, 'chole', 'Chole (Chana masala)', 'chhole chickpea curry', '1 bowl 200 g', 'chickpeas 100, onion 30, tomato 45, oil 8, salt 1.3'],
  [DAL, 'kadhi', 'Kadhi pakora', 'kadi punjabi', '1 bowl 220 g', 'curd 90, besan 22, onion 15, oil 9, salt 1.3'],
  [VEG, 'aloo-gobi', 'Aloo gobi', 'gobhi potato cauliflower sabzi', '1 bowl 150 g', 'potato 60, cauliflower 80, onion 15, oil 8, salt 1'],
  [VEG, 'aloo-matar', 'Aloo matar', 'mutter potato peas sabzi', '1 bowl 180 g', 'potato 70, peas 45, tomato 35, onion 20, oil 7, salt 1.2'],
  [VEG, 'bhindi', 'Bhindi masala', 'okra ladyfinger sabzi', '1 bowl 130 g', 'okra 130, onion 30, oil 9, salt 1'],
  [VEG, 'baingan-bharta', 'Baingan bharta', 'eggplant brinjal sabzi', '1 bowl 170 g', 'eggplant 160, onion 30, tomato 35, oil 8, salt 1.2'],
  [VEG, 'lauki', 'Lauki sabzi', 'doodhi dudhi ghiya bottle gourd', '1 bowl 170 g', 'lauki 170, tomato 25, oil 6, salt 1.1'],
  [VEG, 'cabbage-sabzi', 'Patta gobhi sabzi', 'cabbage', '1 bowl 130 g', 'cabbage 130, peas 15, oil 7, salt 1'],
  [VEG, 'mixed-veg', 'Mixed veg sabzi', 'mix vegetable curry', '1 bowl 170 g', 'potato 40, carrot 30, beans 30, peas 25, cauliflower 30, tomato 25, oil 9, salt 1.2'],
  [VEG, 'palak-paneer', 'Palak paneer', 'spinach saag', '1 bowl 200 g', 2709631],
  [VEG, 'paneer-butter-masala', 'Paneer butter masala', 'makhani makhanwala', '1 bowl 200 g', 'paneer 70, tomato 80, onion 20, butter 12, cream 15, cashew 8, sugar 2, salt 0.5'],
  [VEG, 'matar-paneer', 'Matar paneer', 'mutter peas', '1 bowl 200 g', 'paneer 50, peas 45, tomato 55, onion 30, oil 9, salt 0.8'],
  [VEG, 'paneer-tikka', 'Paneer tikka', 'kebab kabab tandoori', '6 piece 160 g', 'paneer 100, curd 25, capsicum 25, onion 25, oil 6, salt 0.3'],
  [VEG, 'paneer-bhurji', 'Paneer bhurji', '', '1 bowl 150 g', 'paneer 85, onion 30, tomato 30, capsicum 10, oil 6, salt 0.2'],
  [MEAT, 'butter-chicken', 'Butter chicken', 'murgh makhani', '1 bowl 220 g', 'chicken 130, tomato 80, onion 15, butter 12, cream 18, cashew 7, sugar 2, salt 1.4'],
  [MEAT, 'chicken-curry', 'Chicken curry', 'murgh masala', '1 bowl 220 g', 'chicken 140, onion 45, tomato 40, oil 11, salt 1.4'],
  [MEAT, 'chicken-tikka', 'Chicken tikka', 'murgh kebab kabab tandoori boneless', '6 piece 130 g', 'chicken 170, curd 25, oil 6, salt 1.3'],
  [MEAT, 'chicken-wings-fried', 'Chicken wings, fried', 'crispy hot', '4 wing 220 g', 2706068],
  [MEAT, 'chicken-wings-grilled', 'Chicken wings, grilled', 'tandoori roasted bbq', '4 wing 140 g', 2706062],
  [MEAT, 'tandoori-chicken', 'Tandoori chicken', 'murgh tangdi', '1 plate 160 g', 'chicken 200, curd 25, oil 6, salt 1.5'],
  [MEAT, 'mutton-curry', 'Mutton curry', 'goat lamb rogan josh', '1 bowl 220 g', 'goat 150, onion 45, tomato 40, oil 14, salt 1.4'],
  [MEAT, 'fish-curry', 'Fish curry', 'machli macher jhol', '1 bowl 220 g', 'fish 120, onion 30, tomato 40, oil 10, salt 1.4'],
  [MEAT, 'egg-curry', 'Egg curry', 'anda', '1 bowl 230 g', 'egg 100, onion 45, tomato 45, oil 10, salt 1.3'],
  [MEAT, 'boiled-egg', 'Boiled egg', 'anda', '1 egg 50 g', 2707154],
  [MEAT, 'omelette', 'Omelette, 2 eggs', 'omelet masala anda', '1 omelette 110 g', 2707200],
  [MEAT, 'egg-bhurji', 'Egg bhurji', 'anda scrambled', '1 plate 150 g', 'egg 100, onion 30, tomato 20, oil 8, salt 0.8'],
  [DAIRY, 'curd', 'Curd (Dahi)', 'yogurt yoghurt plain', '1 bowl 150 g', 'curd 150'],
  [DAIRY, 'raita', 'Raita', 'boondi cucumber', '1 bowl 150 g', 'curd 110, cucumber 25, onion 10, salt 0.7'],
  [SWEET, 'gulab-jamun', 'Gulab jamun', 'jaman', '1 piece 50 g', 'condensed 8, milk 40, maida 5, ghee 4, sugar 15'],
  [SWEET, 'jalebi', 'Jalebi', 'jilebi', '2 piece 60 g', 'maida 17, ghee 8, sugar 27'],
  [SWEET, 'rasgulla', 'Rasgulla', 'rosogolla', '1 piece 50 g', 'paneer 13, sugar 16'],
  [SWEET, 'besan-ladoo', 'Besan ladoo', 'laddu laddoo', '1 ladoo 40 g', 'besan 16, ghee 10, sugar 14'],
  [SWEET, 'barfi', 'Barfi, milk', 'burfi khoya', '1 piece 35 g', 2705700],
  [SWEET, 'kheer', 'Kheer', 'rice pudding payasam', '1 bowl 150 g', 'milk 160, rice 10, sugar 15, cashew 3'],
  [SWEET, 'suji-halwa', 'Suji halwa', 'sheera kesari', '1 bowl 120 g', 'suji 28, ghee 15, sugar 26'],
];
const NUMBERS = { calories: '208', protein: '203', carbs: '205', sugar: '269', fat: '204', saturatedFat: '606', transFat: '605', fibre: '291', sodium: '307' };
const foods = new Map(process.argv.slice(2, 4).flatMap((f) => Object.values(JSON.parse(readFileSync(f, 'utf8')))[0]).map((f) => [f.fdcId, f]));
const get = (id) => { const f = foods.get(id); if (!f) throw new Error(`USDA food ${id} not found`); return f; };
const valueOf = (f, no) => f.foodNutrients.find((x) => x.nutrient.number === no)?.amount;
const round = (n) => Math.round(n * 1000) / 1000;

const out = LIST.map(([category, id, name, words, portion, source]) => {
  const p = portion.match(/^(\d+) (.+) (\d+) (g|ml)$/);
  if (!p) throw new Error(`${name}: portion "${portion}"`);
  const parts = typeof source === 'number' ? [[get(source), +p[3]]] : source.split(', ').map((x) => { const [k, g] = x.split(' '); if (!INGREDIENTS[k] || !(+g > 0)) throw new Error(`${name}: "${x}"`); return [get(INGREDIENTS[k]), +g]; });
  const perServing = {};
  for (const [k, no] of Object.entries(NUMBERS)) {
    // Unknown in one ingredient means unknown for the dish. It is never counted as zero.
    const values = parts.map(([f, g]) => { const v = valueOf(f, no); return v === undefined ? undefined : (v * g) / 100; });
    if (!values.includes(undefined)) perServing[k] = round(values.reduce((a, b) => a + b, 0));
  }
  return { id, name, words, category, from: typeof source === 'number' ? `USDA ${source}: ${get(source).description}` : `Recipe: ${source}`, count: +p[1], piece: p[2], [p[4] === 'g' ? 'weightG' : 'volumeMl']: +p[3], perServing };
});
writeFileSync(new URL('../src/data/commonDishes.json', import.meta.url), '[\n' + out.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n');
console.log(`${out.length} dishes`);
