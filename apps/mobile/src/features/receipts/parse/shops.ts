import type { ExpenseCategory } from '@settlr/api-types';

export interface Shop {
  name: string;
  category: ExpenseCategory;
  /** Other ways it's printed. */
  also?: readonly string[];
  /** The name is an ordinary word or very short: it only counts when it's the whole line (`also` always counts). */
  alone?: boolean;
}

const shops = (category: ExpenseCategory, ...names: (string | Omit<Shop, 'category'>)[]): Shop[] =>
  names.map((shop) => (typeof shop === 'string' ? { name: shop, category } : { ...shop, category }));

const alone = (name: string, ...also: string[]): Omit<Shop, 'category'> => ({ name, also, alone: true });
const also = (name: string, ...other: string[]): Omit<Shop, 'category'> => ({ name, also: other });

/** Well-known chains in Italy, and some people meet when travelling in Europe. */
export const SHOPS: readonly Shop[] = [
  ...shops(
    'groceries',
    'Esselunga', 'Conad City', 'Conad Superstore', 'Conad', 'Carrefour Market', 'Carrefour Express', 'Carrefour', 'Lidl', 'Eurospin',
    also('Penny', 'PENNY MARKET'), 'Famila', 'Despar', 'Eurospar', 'Interspar', 'Tigros', also('NaturaSì', 'NATURASI'),
    also('Pam', 'PAM PANORAMA', 'PAM LOCAL'), 'Todis', 'Bennet', 'Il Gigante', 'Ipercoop', also('Iper', 'IPER LA GRANDE I'),
    alone('Coop'), alone('Pam'), alone('MD'), alone('Aldi'), alone('Crai'), alone('Sigma'), alone('Unes'), alone("In's", "IN'S MERCATO"),
    'Rewe', 'Edeka', 'Kaufland', alone('Netto', 'NETTO MARKEN-DISCOUNT'), 'Monoprix', 'Franprix', 'Intermarché', 'E.Leclerc', 'Auchan',
    'Mercadona', 'Eroski', alone('Dia'), 'Tesco', "Sainsbury's", 'Waitrose', 'SuperValu', 'Dunnes Stores', alone('Spar'), alone('Billa'),
    alone('Hofer'), 'Albert Heijn', 'Migros', alone('Denner'),
  ),
  ...shops(
    'food',
    'Autogrill', "McDonald's", 'Burger King', alone('KFC'), 'Starbucks', 'Old Wild West', 'Roadhouse', 'Rossopomodoro', 'La Piadineria',
    'Spizzico', 'Chef Express', 'Five Guys', alone('Subway'), 'Pret A Manger', 'Eataly', 'Deliveroo', 'Glovo', 'Just Eat', "Domino's",
    'Vapiano', 'Nordsee', 'Costa Coffee', 'Alice Pizza', 'Flunch', 'Uber Eats', 'Venchi', 'Grom',
  ),
  ...shops(
    'transport',
    alone('Eni', 'ENI STATION', 'ENILIVE'), also('Q8', 'Q8EASY', 'Q8 EASY'), alone('IP'), 'Tamoil', alone('Esso'),
    alone('Shell'), 'TotalEnergies', 'Repsol', 'Cepsa', alone('Aral'), alone('BP'), 'Trenitalia', also('Italo', 'ITALO TRENO'), 'Trenord',
    alone('ATM'), alone('ATAC'), 'FlixBus', alone('Uber'), 'Free Now', also("Autostrade per l'Italia", 'AUTOSTRADE'), 'Telepass', 'EasyPark',
    'SNCF', 'Deutsche Bahn', 'Renfe',
  ),
  ...shops('travel', 'Ryanair', 'easyJet', 'ITA Airways', 'Lufthansa', 'Vueling', 'Wizz Air', 'Air France', 'Costa Crociere'),
  ...shops(
    'accommodation',
    'Booking.com', 'Airbnb', 'Novotel', 'Mercure', 'Ibis Styles', alone('Ibis'), 'B&B Hotels', 'NH Hotels', 'Hilton', 'Marriott', 'Best Western',
    'Holiday Inn', 'Motel One', 'Premier Inn',
  ),
  ...shops(
    'shopping',
    'IKEA', 'Zara', 'H&M', 'OVS', 'Decathlon', 'MediaWorld', 'Unieuro', 'Euronics', 'Primark', 'Leroy Merlin', alone('OBI'), 'Bricocenter',
    'Feltrinelli', 'Mondadori', 'Flying Tiger', 'Uniqlo', 'Bershka', 'Pull&Bear', 'Stradivarius', 'Benetton', 'Calzedonia', 'Intimissimi',
    'Kiko', 'Sephora', alone('Douglas'), 'Acqua & Sapone', 'Tigotà', 'Rinascente', alone('Coin'), 'Maisons du Monde', 'Fnac', 'MediaMarkt',
    alone('Saturn'), 'Rossmann', alone('dm', 'DM DROGERIE MARKT', 'DM-DROGERIE MARKT'), alone('Action'), 'Cisalfa', 'Foot Locker', 'Upim', 'GameStop',
  ),
  ...shops('health', 'LloydsFarmacia'),
  ...shops('entertainment', 'UCI Cinemas', 'The Space Cinema', 'Gardaland', 'TicketOne', 'Mirabilandia'),
  ...shops('utilities', 'Enel Energia', 'Vodafone', 'WindTre', 'Fastweb', 'Iren', 'A2A'),
];

/**
 * Words that tell what kind of place it is. `name`: in the top rows, where the shop's name is.
 * `anywhere`: words that aren't on other receipts, so they count in the items too.
 */
export const CATEGORY_WORDS: readonly { category: ExpenseCategory; name: readonly string[]; anywhere: readonly string[] }[] = [
  {
    category: 'health',
    name: ['FARMACIA', 'PARAFARMACIA', 'PHARMACY', 'APOTHEKE', 'PHARMACIE', 'ERBORISTERIA', 'OTTICA', 'DENTISTA', 'STUDIO MEDICO', 'AMBULATORIO', 'CLINICA'],
    anywhere: ['FARMACO', 'MEDICINALE', 'TICKET SANITARIO'],
  },
  {
    category: 'accommodation',
    name: ['HOTEL', 'ALBERGO', 'HOSTEL', 'OSTELLO', 'AGRITURISMO', 'B&B', 'BED & BREAKFAST', 'RESIDENCE', 'CAMPING', 'GUESTHOUSE', 'PENSIONE', 'GASTHOF', 'AFFITTACAMERE', 'LOCANDA'],
    anywhere: ['TASSA DI SOGGIORNO', 'IMPOSTA DI SOGGIORNO', 'PERNOTTAMENTO', 'CAMERA DOPPIA', 'CAMERA SINGOLA', 'CITY TAX', 'UBERNACHTUNG'],
  },
  {
    category: 'transport',
    name: ['TAXI', 'RADIOTAXI', 'PARCHEGGIO', 'PARKING', 'AUTORIMESSA', 'GARAGE', 'PARKHAUS', 'AUTOSTRADE', 'AUTOSTRADA', 'DISTRIBUTORE', 'STAZIONE DI SERVIZIO', 'CARBURANTI', 'TANKSTELLE', 'TRASPORTI', 'AUTONOLEGGIO', 'AUTOLAVAGGIO', 'STATION SERVICE', 'GASOLINERA', 'APARCAMIENTO'],
    anywhere: ['CARBURANTE', 'GASOLIO', 'BENZINA', 'DIESEL', 'SENZA PIOMBO', 'PEDAGGIO', 'POMPA', 'TITOLO DI VIAGGIO', 'LICENZA TAXI'],
  },
  {
    category: 'entertainment',
    name: ['CINEMA', 'MULTISALA', 'TEATRO', 'THEATRE', 'THEATER', 'MUSEO', 'MUSEUM', 'MUSEE', 'KINO', 'CINE', 'BOWLING', 'LUNA PARK', 'ACQUARIO', 'DISCOTECA', 'PALESTRA', 'PISCINA', 'PADEL'],
    anywhere: ['SIGILLO FISCALE', 'SPETTACOLO'],
  },
  {
    category: 'groceries',
    name: ['SUPERMERCATO', 'SUPERMERCATI', 'SUPERMARKET', 'SUPERMARKT', 'SUPERMARCHE', 'SUPERMERCADO', 'IPERMERCATO', 'MINIMARKET', 'MINI MARKET', 'ALIMENTARI', 'MACELLERIA', 'ORTOFRUTTA', 'FRUTTA E VERDURA', 'PESCHERIA', 'SALUMERIA', 'PANIFICIO', 'CASEIFICIO', 'DISCOUNT'],
    anywhere: [],
  },
  {
    category: 'food',
    name: [
      'RISTORANTE', 'TRATTORIA', 'PIZZERIA', 'PIZZA', 'OSTERIA', 'BAR', 'CAFFE', 'CAFFETTERIA', 'CAFE', 'GELATERIA', 'PASTICCERIA', 'TAVERNA', 'ENOTECA',
      'BISTROT', 'BISTRO', 'PUB', 'PANINOTECA', 'ROSTICCERIA', 'TAVOLA CALDA', 'BIRRERIA', 'SUSHI', 'KEBAB', 'PIADINERIA', 'BRACERIA', 'RISTORAZIONE',
      'RESTAURANT', 'DINER', 'GRILL', 'COFFEE', 'GASTHAUS', 'GASTSTATTE', 'WIRTSHAUS', 'BRASSERIE', 'BOULANGERIE', 'CREPERIE', 'TABERNA', 'CERVECERIA',
      'CAFETERIA', 'RESTAURANTE', 'BACKEREI', 'IMBISS', 'MENSA', 'HOSTARIA', 'COCKTAIL',
    ],
    anywhere: ['COPERTO', 'COPERTI', 'TAVOLO', 'TISCH', 'COUVERTS', 'CUBIERTOS'],
  },
  {
    category: 'shopping',
    name: ['ABBIGLIAMENTO', 'CALZATURE', 'LIBRERIA', 'PROFUMERIA', 'FERRAMENTA', 'CARTOLERIA', 'GIOIELLERIA', 'CASALINGHI', 'GIOCATTOLI', 'BOUTIQUE', 'BOOKSHOP', 'FIORAIO', 'FIORI', 'MODA'],
    anywhere: [],
  },
  { category: 'utilities', name: ['ENERGIA', 'LUCE E GAS', 'TELECOMUNICAZIONI'], anywhere: [] },
];
