/**
 * @fileoverview Everyday phrases and the phrases the source uses for them.
 *
 * How the search reads a row:
 * - Both sides are compared by word stem, so plurals and verb forms need no phrase of their own.
 * - A phrase is met in the query in this order of words. Filler words may stand between them: "child
 *   bride" is met in "the child who is a bride".
 * - A wording is met where a single title holds all its words, in any order. The first of a row is
 *   what the source calls the phrase: a title with it counts as much as one with the phrase, when
 *   the phrase has several words.
 * - A word counts for itself too. A row is only for what the source calls something else.
 *
 * A row belongs here when it is true of the words in general, not when it helps one query.
 *
 * @module data/search-synonyms
 */

import type { SynonymRow } from './types.js';

/** Phrases, separated by commas, that share the wordings of the source. */
interface SynonymGroup {
  readonly means: readonly string[];
  readonly phrases: string;
}

const GROUPS: readonly SynonymGroup[] = [
  // People.
  { means: ['children'], phrases: 'kid, youngster, childhood, boy' },
  { means: ['infant', 'neonatal', 'newborns'], phrases: 'baby, newborn, infant, infancy' },
  { means: ['under-five', 'children under 5'], phrases: 'toddler, under 5, under five' },
  { means: ['adolescent', 'youth'], phrases: 'teen, teenager, adolescence' },
  { means: ['youth', 'young people'], phrases: 'young people, young adults' },
  { means: ['maternal', 'maternity', 'pregnant'], phrases: 'mum, mom, mother, motherhood' },
  { means: ['pregnant', 'adolescent birth', 'family planning'], phrases: 'pregnancy' },
  { means: ['women'], phrases: 'female, lady' },
  {
    means: ['intimate partner', 'married'],
    phrases: 'wife, husband, spouse, girlfriend, boyfriend',
  },
  {
    means: ['pensionable age', 'older persons disabilities'],
    phrases:
      'elderly, old people, older people, old age, senior citizen, pensioner, retirement, retiree, seniors',
  },
  { means: ['disabilities'], phrases: 'wheelchair, handicapped, special needs, blind, deaf' },
  { means: ['rural'], phrases: 'village, countryside' },
  { means: ['cities', 'urban'], phrases: 'town, city dweller, inner city' },
  {
    means: ['developing countries', 'least developed countries'],
    phrases: 'third world, developing world, global south, poorer countries, poorest countries',
  },
  { means: ['least developed countries'], phrases: 'ldc' },
  { means: ['indigenous'], phrases: 'tribe, tribal, aboriginal, native people, first nations' },
  {
    means: ['agriculture', 'food producers'],
    phrases: 'farmer, farm, crop, agribusiness, cropland, farmland',
  },
  {
    means: ['small-scale food producers'],
    phrases:
      'smallholder, small farmer, small farm, peasant, family farm, subsistence farmer, subsistence farming',
  },
  {
    means: ['deaths', 'mortality'],
    phrases:
      'die, died, dying, dead, killed, fatality, casualty, loss of life, lives lost, death toll',
  },
  { means: ['mortality'], phrases: 'death' },
  { means: ['deaths'], phrases: 'mortality' },

  // Goal 1.
  {
    means: ['poverty'],
    phrases: 'breadline, poor, impoverished, destitute, low income, penniless, hardship, deprived',
  },
  { means: ['poverty line'], phrases: 'poverty headcount' },
  {
    // The search reads amounts such as "$2.15 a day" as "dollar a day".
    means: ['international poverty line'],
    phrases: 'dollar a day, extreme poverty, absolute poverty, abject poverty',
  },
  {
    means: ['employed population below international poverty line'],
    phrases: 'working poor, working poverty, poor workers, low paid workers',
  },
  { means: ['multidimensional poverty children'], phrases: 'poor children' },
  {
    means: ['social protection', 'cash benefit'],
    phrases:
      'welfare, social security, safety net, social care, social insurance, welfare state, benefit, cash transfer, handout',
  },
  {
    means: ['child family cash benefit'],
    phrases: 'child support, child allowance, family allowance, family benefit',
  },
  {
    means: ['maternity cash benefit'],
    phrases: 'maternity leave, maternity pay, parental leave, paternity leave',
  },
  {
    means: ['secure tenure rights to land', 'ownership agricultural land', 'rights to land'],
    phrases:
      'land title, title deed, deed, land ownership, own land, landowner, landless, home ownership, homeownership, homeowner, land tenure, land grab, property owner, property rights',
  },
  {
    means: ['disasters'],
    phrases:
      'natural disaster, flood, storm, hurricane, cyclone, typhoon, tornado, earthquake, tsunami, wildfire, bushfire, landslide, volcano, heatwave, heat wave, extreme weather, catastrophe, avalanche',
  },
  { means: ['water stress', 'disasters'], phrases: 'drought' },
  {
    means: ['economic loss attributed to disasters'],
    phrases: 'storm damage, flood damage, cost of disasters, disaster cost',
  },
  {
    means: ['disaster risk reduction strategies'],
    phrases:
      'disaster preparedness, emergency planning, disaster plan, early warning, civil protection, resilience',
  },
  {
    means: ['government spending', 'government expenditures'],
    phrases: 'public spending, state spending, public expenditure, government budget, public money',
  },
  {
    means: ['government spending education'],
    phrases: 'education budget, school funding, spending on schools, education funding',
  },
  {
    means: ['government spending health'],
    phrases: 'health budget, healthcare spending, health funding',
  },

  // Goal 2.
  {
    means: ['undernourishment', 'food insecurity'],
    phrases:
      'hunger, hungry, starvation, starving, famine, food shortage, enough to eat, enough food, empty stomach',
  },
  {
    means: ['food insecurity'],
    phrases: 'food security, food poverty, food bank, skipping meals, food crisis',
  },
  {
    means: ['undernourishment', 'malnutrition'],
    phrases: 'malnourished, underfed, undernutrition',
  },
  { means: ['undernourishment', 'stunted', 'wasted'], phrases: 'malnutrition' },
  {
    means: ['stunted'],
    phrases:
      'short for age, stunted growth, growth stunting, growth failure, too short, chronic malnutrition, poor growth',
  },
  {
    means: ['wasted'],
    phrases: 'underweight, too thin, skinny, emaciated, acute malnutrition, severe malnutrition',
  },
  { means: ['overweight'], phrases: 'obesity, fat, too heavy, weight problem' },
  { means: ['anaemia'], phrases: 'anaemic, anemic, iron deficiency, low iron' },
  {
    means: ['minimum dietary diversity'],
    phrases:
      'diet, balanced diet, healthy diet, healthy eating, nutrition, varied diet, nutritious food, vitamins, fruit and vegetables',
  },
  {
    means: ['food price anomalies'],
    phrases:
      'grocery, food cost, food inflation, cost of food, supermarket, staple food, bread price',
  },
  {
    means: ['productivity food producers', 'farm output value'],
    phrases: 'crop yield, harvest, farm output, yield, farm productivity',
  },
  {
    means: ['income of small-scale food producers', 'net farm income'],
    phrases: 'farm income, farmer income, farmers earn',
  },
  {
    means: ['breeds'],
    phrases:
      'livestock, cattle, cow, goat, sheep, poultry, farm animal, chicken, pig, rare breed, animal breed',
  },
  {
    means: ['plant genetic resources'],
    phrases: 'seed, seed bank, seed vault, gene bank, crop diversity',
  },
  {
    means: ['sustainable agriculture'],
    phrases:
      'organic farming, sustainable farming, organic food, soil health, regenerative farming',
  },
  { means: ['fertilizers'], phrases: 'fertiliser' },
  { means: ['pesticides'], phrases: 'weedkiller, insecticide, herbicide' },
  { means: ['agricultural export subsidies'], phrases: 'farm subsidy, agricultural subsidy' },

  // Goal 3.
  {
    means: ['maternal mortality', 'births attended'],
    phrases: 'childbirth, giving birth, labour ward, maternity ward',
  },
  {
    means: ['maternal mortality'],
    phrases:
      'maternal health, mothers dying, mothers die, death in childbirth, dying in childbirth, die in childbirth, died in childbirth, pregnancy death, dying while pregnant',
  },
  {
    means: ['births attended by skilled health personnel'],
    phrases: 'midwife, delivery room, hospital birth, home birth, obstetrician, assisted birth',
  },
  {
    means: ['under-five mortality', 'infant mortality'],
    phrases: 'child death, child mortality, children dying, child survival, death of children',
  },
  {
    means: ['infant mortality', 'neonatal mortality'],
    phrases: 'baby death, infant death, cot death, babies dying, babies die',
  },
  {
    means: ['neonatal mortality'],
    phrases:
      'first month of life, first days of life, newborn death, stillbirth, stillborn, premature baby',
  },
  {
    means: ['hiv infections'],
    phrases: 'aids, hiv positive, human immunodeficiency virus, sexually transmitted',
  },
  { means: ['tuberculosis'], phrases: 'tb' },
  { means: ['malaria'], phrases: 'mosquito, bed net, mosquito net' },
  { means: ['hepatitis b'], phrases: 'hep b, jaundice, liver disease' },
  {
    means: ['neglected tropical diseases'],
    phrases:
      'dengue, leprosy, trachoma, river blindness, sleeping sickness, parasite, intestinal worms, bilharzia, schistosomiasis, elephantiasis, rabies, chagas, leishmaniasis',
  },
  {
    means: ['unsafe water unsafe sanitation'],
    phrases:
      'cholera, dysentery, diarrhoea, diarrhea, typhoid, waterborne disease, dirty water deaths',
  },
  {
    means: ['cardiovascular disease'],
    phrases: 'heart attack, stroke, high blood pressure, hypertension, heart',
  },
  {
    means: ['chronic respiratory disease'],
    phrases: 'lung disease, asthma, copd, bronchitis',
  },
  { means: ['cancer'], phrases: 'tumour, tumor, oncology' },
  {
    means: ['cardiovascular disease cancer diabetes'],
    phrases: 'chronic illness, noncommunicable disease, ncd, long term illness',
  },
  {
    means: ['suicide mortality'],
    phrases:
      'taking their own life, taking their own lives, kill themselves, self harm, mental health, mental illness, depression, mental disorder',
  },
  {
    means: ['substance use disorders'],
    phrases:
      'addict, rehab, overdose, heroin, opioid, cocaine, cannabis, drug user, narcotic, illegal drugs, drug problem, drugs',
  },
  {
    means: ['alcohol consumption', 'alcohol use disorders'],
    phrases:
      'drinking, alcoholic, booze, beer, wine, liquor, heavy drinking, binge drinking, drunk, drunkenness',
  },
  {
    means: ['road traffic injuries'],
    phrases:
      'car crash, road death, traffic death, road safety, drunk driving, drink driving, drunk driver, car wreck, motorbike, motorcycle, pedestrian, cyclist, killed on the road, traffic safety, speeding, road crash, vehicle accident, car',
  },
  {
    means: ['family planning', 'contraceptive use'],
    phrases:
      'contraception, birth control, condom, family size, unwanted pregnancy, unplanned pregnancy, unintended pregnancy',
  },
  {
    means: ['adolescent birth rate'],
    phrases:
      'fertility, teen pregnancy, teenage pregnancy, teenage mother, teen mother, young mother, teen mom, teenage mum, schoolgirl pregnancy, schoolgirl mother, adolescent pregnancy, underage pregnancy, teen birth, pregnant teenager, pregnant schoolgirl, pregnant girl, child mother',
  },
  {
    means: ['universal health coverage', 'essential health services'],
    phrases:
      'health coverage, healthcare, health care, health insurance, medical care, see a doctor, clinic, hospital, health service, national health service, access to health care, ambulance, surgery',
  },
  {
    means: ['out-of-pocket household expenditure on health'],
    phrases:
      'medical bill, medical cost, healthcare cost, health care cost, hospital bill, doctor bill, cost of treatment, cost of healthcare, cost of health care, medical debt, medical expense, health expense, out of pocket health spending, out of pocket spending, pay for health care, pay for treatment',
  },
  {
    means: ['fine particulate matter', 'air pollution'],
    phrases:
      'smog, dirty air, air quality, haze, fumes, soot, exhaust, polluted air, clean air, pm2 5, pm 2 5, pm10, particulates',
  },
  { means: ['fine particulate matter'], phrases: 'air pollution' },
  {
    means: ['household air pollution'],
    phrases: 'indoor air, indoor smoke, indoor pollution, cooking smoke, smoke in the home',
  },
  {
    means: ['unintentional poisoning', 'hazardous'],
    phrases: 'poison, lead poisoning, carbon monoxide, toxic',
  },
  { means: ['minamata convention', 'unintentional poisonings'], phrases: 'mercury' },
  { means: ['tobacco use'], phrases: 'smoking, smoker, cigarette, vaping, nicotine, cigar' },
  {
    means: ['vaccine'],
    phrases:
      'jab, immunization, inoculation, booster, flu shot, childhood shots, unvaccinated, polio',
  },
  {
    means: ['covered by all vaccines', 'vaccine'],
    phrases:
      'vaccine coverage, immunization coverage, vaccination rate, vaccine uptake, fully vaccinated',
  },
  { means: ['pertussis vaccine'], phrases: 'whooping cough' },
  { means: ['hpv vaccine'], phrases: 'cervical cancer' },
  {
    means: ['international health regulations', 'health emergency preparedness'],
    phrases:
      'covid, covid 19, coronavirus, pandemic, epidemic, outbreak, disease outbreak, ebola, quarantine',
  },
  {
    means: ['essential medicines'],
    phrases:
      'medicine, medication, pharmacy, pharmacist, essential drugs, insulin, pills, drug shortage, medicine shortage',
  },
  {
    means: ['health worker density', 'health worker distribution'],
    phrases:
      'doctor, nurse, physician, surgeon, dentist, medical staff, healthcare worker, health care worker, hospital staff, health staff, paramedic, health workforce, health professional',
  },
  {
    means: ['bloodstream infection'],
    phrases: 'superbug, antibiotic, amr, drug resistant, bacteria, sepsis, blood poisoning',
  },

  // Goal 4.
  {
    means: ['minimum proficiency level in reading and mathematics'],
    phrases:
      'read, maths, numeracy, arithmetic, exam, exam result, test score, test result, learning outcome, education quality, quality of education, basic skills, pisa, school grades, school results, learning poverty, learning crisis',
  },
  {
    means: ['literacy rate'],
    phrases: 'illiterate, illiteracy, read and write, read or write, learn to read, adults read',
  },
  { means: ['education', 'schools'], phrases: 'school' },
  {
    means: ['completion rate education'],
    phrases:
      'school dropout, dropout, drop out, leave school, left school, finish school, complete school, school completion, graduation, out of school, not in school, school attendance, attend school, go to school, school enrolment, enrolment, truancy, high school, secondary school, primary school, school leaver, quit school',
  },
  {
    means: ['organized learning one year before primary entry age'],
    phrases:
      'preschool, pre school, nursery, nursery school, kindergarten, early education, early years, early childhood, early childhood education, childcare, child care, daycare, day care, creche, pre k',
  },
  {
    means: ['developmentally on track'],
    phrases: 'school readiness, ready for school, developmental milestone, early development',
  },
  {
    means: ['formal and non-formal education and training'],
    phrases:
      'adult education, adult learning, evening class, night school, vocational training, apprenticeship, apprentice, trade school, lifelong learning, retraining, college, university, higher education, training course, tertiary education, continuing education',
  },
  {
    means: ['information and communications technology skills', 'computers'],
    phrases:
      'computer skills, digital skill, digital literacy, computer literacy, computer literate, spreadsheet, coding, computer programming, it skills, tech skills, computer',
  },
  {
    means: ['gender parity index education'],
    phrases:
      'girls in school, education gap, education inequality, gender gap in education, girls and boys in school',
  },
  {
    means: ['education for sustainable development', 'greening education'],
    phrases: 'environmental education, civics',
  },
  {
    means: ['schools with access'],
    phrases:
      'school building, school facility, classroom, school toilet, school infrastructure, school equipment, school water',
  },
  {
    means: ['schools', 'education', 'students'],
    phrases: 'pupil, student, schoolchild, schoolchildren, schoolgirl, schoolboy',
  },
  {
    means: ['scholarships'],
    phrases: 'student grant, study abroad, bursary, student funding, foreign student',
  },
  {
    means: ['teachers with the minimum required qualifications'],
    phrases:
      'unqualified teacher, teacher training, trained teacher, untrained teacher, teacher quality, qualified teacher, good teachers, teaching',
  },

  // Goal 5.
  {
    means: ['legal frameworks gender equality', 'gender equality'],
    phrases:
      'sexism, sexist, gender discrimination, sex discrimination, gender equality law, gender law, feminism, gender inequality, gender gap',
  },
  {
    // "Current or former" puts 5.2.1 before 5.2.2, which is on persons "other than an intimate partner".
    means: ['violence by a current or former intimate partner', 'intimate partner violence'],
    phrases:
      'domestic violence, domestic abuse, wife beating, beaten by husband, abusive partner, abusive husband, abusive relationship, battered women, spousal abuse, violence at home, violence in the home, violent husband, violent partner, marital rape, partner abuse, partner violence, family violence',
  },
  {
    means: [
      'women subjected violence current former intimate partner',
      'women subjected violence intimate partner',
      'violence against women',
    ],
    phrases:
      'violence against women, gender based violence, gbv, abused women, femicide, women abused',
  },
  {
    means: ['sexual violence', 'sexual assault'],
    phrases: 'rape, sexual abuse, sex crime, sexual assault, molested, sex attack, sex offence',
  },
  {
    means: ['experienced sexual violence by age 18'],
    phrases: 'child sexual abuse, childhood sexual abuse, sexually abused as children',
  },
  { means: ['sexual harassment'], phrases: 'harassment, catcalling, groping, stalking' },
  {
    means: ['married before age 18', 'married before age 15'],
    phrases:
      'marriage, child marriage, child bride, underage marriage, marry young, young bride, child wedding',
  },
  {
    means: ['female genital mutilation'],
    phrases:
      'fgm, female circumcision, circumcision, genital cutting, female genital cutting, girls cut',
  },
  {
    means: ['unpaid domestic chores and care work', 'unpaid care work'],
    phrases:
      'housework, household chore, chore, housekeeping, cleaning, childminding, caregiving, carer, care work, unpaid work, looking after children, looking after family, caring for relatives, stay at home mother, domestic labour, homemaker, housewife',
  },
  {
    means: ['national parliaments', 'parliament'],
    phrases:
      'mp, parliament, parliamentarian, congress, senate, lawmaker, legislator, member of parliament, politician, elected official, deputies',
  },
  {
    means: ['seats held by women in national parliaments'],
    phrases:
      'female mp, women mp, female politician, woman politician, women in politics, women in congress, congresswoman, women lawmakers, female lawmaker, female senator, women in power, female representation, women representation',
  },
  {
    means: ['local governments', 'elected seats held by women local government'],
    phrases:
      'women councillor, female councillor, councillor, local council, mayor, town hall, women mayor, city council',
  },
  {
    means: ['managerial positions', 'management positions'],
    phrases: 'boss, manager, executive, ceo, chief executive, boardroom, director, leadership',
  },
  {
    means: ['women in managerial positions'],
    phrases:
      'female boss, female manager, female ceo, female executive, women leader, female leader, women in business, women in charge, glass ceiling, women on boards, women in senior roles, women in top jobs',
  },
  {
    means: ['women make their own informed decisions regarding sexual relations'],
    phrases:
      'bodily autonomy, consent, say no to sex, refuse sex, right to choose, control over their bodies',
  },
  { means: ['sexuality education'], phrases: 'sex education, sex ed' },
  {
    means: [
      'share of women among owners agricultural land',
      'women equal rights to land ownership',
    ],
    phrases:
      'women own land, women landowners, female landowner, land owned by women, women farmers, female farmer, land inheritance',
  },
  {
    means: ['own a mobile telephone', 'mobile network'],
    phrases: 'cell phone, cellphone, smartphone, smart phone, phone, telephone, handset, mobile',
  },
  { means: ['public allocations for gender equality'], phrases: 'gender budget' },

  // Goal 6.
  {
    means: ['safely managed drinking water', 'drinking water'],
    phrases:
      'clean water, safe water, running water, piped water, water supply, potable, drinkable, water to drink, clean drinking water, bottled water, tap, water access, access to water, fresh water, borehole, water pump',
  },
  {
    means: ['water use efficiency'],
    phrases: 'irrigation, leaky pipe, water leak, wasting water, water waste, saving water',
  },
  {
    means: ['safely managed sanitation', 'sanitation'],
    phrases:
      'toilet, latrine, loo, bathroom, sewer, restroom, outhouse, lavatory, septic tank, flush',
  },
  {
    means: ['handwashing facilities'],
    phrases: 'soap, hand washing, wash hands, hygiene, hand hygiene',
  },
  {
    means: ['wastewater'],
    phrases: 'sewage, waste water, effluent, raw sewage, sewage treatment',
  },
  {
    means: ['good ambient water quality', 'wastewater'],
    phrases:
      'river pollution, polluted river, polluted lake, water pollution, polluted water, dirty river, dirty water, contaminated water, clean river, dirty lake, lake pollution, water contamination, water cleanliness',
  },
  {
    means: ['water stress'],
    phrases:
      'water shortage, water scarcity, running out of water, water crisis, scarce water, lack of water, dry taps, water rationing, short of water, water use',
  },
  {
    means: ['lakes and rivers permanent water area'],
    phrases:
      'shrinking lake, lakes drying, rivers drying, drying lake, disappearing lake, shrinking river, lake level, river level',
  },
  { means: ['wetlands'], phrases: 'swamp, marsh, bog, peatland' },
  { means: ['reservoir'], phrases: 'dam' },
  {
    means: ['transboundary river and lake basins'],
    phrases:
      'shared river, cross border river, border river, international river, river sharing, water sharing, water treaty',
  },

  // Goal 7.
  {
    means: ['electricity'],
    phrases:
      'power, electric, electrification, blackout, power cut, power outage, lighting, off grid, energy poverty, energy access, power supply, mains power, power grid, light bulb',
  },
  {
    means: ['clean fuels and technology'],
    phrases:
      'cooking, stove, cooker, cookstove, firewood, wood fire, wood stove, charcoal, open fire, kerosene, burning wood, cooking gas, solid fuel, dirty fuel, lpg, dung, wood burning, heating',
  },
  {
    means: ['renewable energy', 'renewable electricity'],
    phrases:
      'renewables, solar, wind, wind power, wind farm, wind turbine, solar panel, solar power, solar energy, wind energy, hydropower, hydroelectric, geothermal, green energy, green power, green electricity, alternative energy, biofuel',
  },
  {
    means: ['energy intensity'],
    phrases:
      'energy efficiency, energy saving, saving energy, energy waste, insulation, energy conservation',
  },

  // Goal 8.
  {
    means: ['growth rate of real gdp per capita', 'annual gdp growth'],
    phrases:
      'economy, recession, economic growth, economic output, economic performance, economic development, gdp per capita, gdp per person, standard of living, living standards',
  },
  {
    means: ['real gdp per employed person', 'productivity'],
    phrases:
      'labour productivity, worker productivity, productivity, output per worker, efficiency of workers',
  },
  {
    means: ['informal employment'],
    phrases:
      'informal job, informal work, informal economy, informal worker, off the books, cash in hand, undeclared work, under the table, street vendor, gig economy, gig worker, casual work, casual labour, precarious work, insecure work, grey economy, shadow economy, black economy, day labourer, unregistered work, zero hours',
  },
  {
    means: ['material footprint', 'domestic material consumption'],
    phrases:
      'raw material, resource use, ecological footprint, overconsumption, resource consumption, environmental footprint, mining',
  },
  {
    means: ['hourly earnings'],
    phrases:
      'wage, salary, pay, paid, payslip, paycheck, earn, minimum wage, living wage, take home pay, low pay, income from work, low wage, equal pay, pay gap, gender pay gap, wage gap, unequal pay, gender wage gap',
  },
  {
    means: ['unemployment rate'],
    phrases:
      'jobless, unemployed, jobseeker, job seeker, out of work, looking for work, lost their job, losing jobs, job loss, layoff, laid off, without a job, without work, no job, redundancy, find a job',
  },
  {
    means: ['employment', 'unemployment rate'],
    phrases: 'job, employee, worker, work, occupation, workforce, labour force',
  },
  {
    means: ['youth not in education employment or training'],
    phrases:
      'neet, working or studying, studying or working, in work or school, working or in school, school or work, idle youth, idle young people, youth inactivity, disconnected youth, work or education',
  },
  {
    means: ['child labour', 'children engaged in economic activity'],
    phrases:
      'child worker, child work, working children, kids working, sent to work, sent out to work, child exploitation, children in factories, child labourer, sweatshop',
  },
  {
    means: ['occupational injuries'],
    phrases:
      'workplace accident, work accident, accident at work, injured at work, hurt at work, workplace death, workplace safety, work safety, killed at work, die at work, dying at work, industrial accident, occupational health, occupational accident, health and safety, safety at work, work injury, work related injury, work related death, workplace, on the job',
  },
  {
    means: ['labour rights freedom of association'],
    phrases: 'trade union, union, strike, workers rights, labour law, employment law',
  },
  {
    means: ['tourism'],
    phrases: 'tourist, holidaymaker, holiday, vacation, travel, hotel, visitor, sightseeing',
  },
  {
    means: ['automated teller machines'],
    phrases: 'cash machine, cashpoint, cash point, cash dispenser, cash withdrawal, atm',
  },
  {
    means: ['account at a financial institution'],
    phrases:
      'bank account, unbanked, savings account, savings, mobile banking, mobile payment, financial inclusion, access to banking, financial access, banking',
  },

  // Goal 9.
  {
    means: ['all-season road'],
    phrases:
      'paved road, dirt road, remote village, isolated village, isolated community, remote community, cut off from roads, near a road, all weather road, road network',
  },
  {
    means: ['freight volume', 'container port traffic'],
    phrases:
      'shipping, cargo, port, harbour, truck, lorry, railway, rail, logistics, haulage, goods transport, supply chain',
  },
  {
    means: ['passenger volume'],
    phrases: 'flight, air travel, airport, airline, aviation, plane, air traffic',
  },
  {
    means: ['manufacturing'],
    phrases: 'factory, industrial production, industrial output, assembly line, industry',
  },
  {
    means: ['manufacturing employment'],
    phrases:
      'factory job, factory worker, manufacturing job, industrial job, factory work, jobs in factories, industrial worker, blue collar',
  },
  {
    means: ['small-scale industries'],
    phrases:
      'small business, sme, startup, start up, entrepreneur, small firm, small company, microenterprise, shopkeeper, family business',
  },
  {
    means: ['loan or line of credit'],
    phrases:
      'business loan, loan for small business, loans for small firms, credit, borrow, lending, microfinance, microcredit, lender',
  },
  {
    means: ['carbon dioxide emissions'],
    phrases: 'co2, carbon, carbon pollution, carbon intensity',
  },
  {
    means: ['carbon dioxide emissions', 'greenhouse gas emissions'],
    phrases: 'carbon emissions, carbon footprint, carbon output',
  },
  {
    means: ['greenhouse gas emissions'],
    phrases:
      'climate change, global warming, climate crisis, climate emergency, ghg, greenhouse, net zero, methane, warming planet, heating up, decarbonisation, low carbon, carbon neutral',
  },
  {
    means: ['research and development expenditure'],
    phrases:
      'science spending, science budget, science funding, spending on science, research spending, research funding, research budget, r and d, rnd, innovation, spending on research, scientific research, science',
  },
  {
    means: ['researchers per million inhabitants'],
    phrases: 'scientist, engineer, academic, inventor, research staff',
  },
  {
    means: ['medium and high-tech manufacturing'],
    phrases:
      'hi tech, technology industry, tech industry, advanced manufacturing, electronics industry, tech sector',
  },
  {
    means: ['population covered by a mobile network'],
    phrases:
      'phone signal, signal, mobile coverage, cell coverage, cell service, cell tower, phone mast, network coverage, phone coverage, phone reception, mobile reception, lte, phone network, mobile internet',
  },

  // Goal 10.
  {
    means: ['gini index', 'income bottom 40', 'below 50 percent of median income'],
    phrases:
      'inequality, income inequality, wealth inequality, economic inequality, rich and poor, rich poor gap, wealth gap, income gap, unequal, income distribution, wealth distribution, unfair economy, richest, rich, wealthy, billionaire, one percent, redistribution',
  },
  {
    means: ['below 50 percent of median income', 'poorest 20 percent'],
    phrases: 'relative poverty, poorest half, poorest',
  },
  {
    means: ['discriminated against'],
    phrases:
      'racism, racist, prejudice, bigotry, homophobia, xenophobia, transphobia, hate crime, hate speech, islamophobia, antisemitism, minority rights, treated unfairly, lgbt, gay',
  },
  {
    means: ['non-performing loans', 'regulatory capital'],
    phrases:
      'bad loans, bank failure, bank collapse, banking crisis, financial crisis, financial stability, bank health, bank stability',
  },
  { means: ['migration', 'migrants'], phrases: 'immigration, emigration, migrant, migrate' },
  {
    means: ['deaths and disappearances recorded during migration'],
    phrases:
      'migrant death, migrants drown, migrants dying, migrants die, migrants who died, dying at sea, drown at sea, deaths at sea, border deaths, died crossing the border, die crossing the border, migrant boat, dead migrants, missing migrants, mediterranean crossing',
  },
  {
    means: ['refugees'],
    phrases:
      'asylum, asylum seeker, displaced, flee, fled, exile, forced to flee, refugee camp, forced to leave, driven from their homes, stateless',
  },
  {
    means: ['remittance costs', 'volume of remittances'],
    phrases:
      'sending money home, money sent home, money transfer, wire transfer, sending money abroad, transfer fee, sending cash home, money from abroad',
  },
  {
    means: ['tariff'],
    phrases:
      'import tax, import duty, customs duty, customs, trade barrier, protectionism, trade war',
  },
  {
    means: ['foreign direct investment'],
    phrases: 'overseas investment, foreign investor, inward investment, fdi',
  },
  { means: ['international organizations'], phrases: 'united nations, world bank, imf' },
  {
    means: ['voting rights of developing countries in international organizations'],
    phrases: 'un voting, say at the un, voice in the un',
  },

  // Goal 11.
  {
    means: ['slums'],
    phrases:
      'shantytown, shanty town, shanty, favela, ghetto, squatter, slum dweller, tent city, shack',
  },
  {
    means: ['inadequate housing', 'slums'],
    phrases:
      'housing, bad housing, poor housing, homeless, overcrowded, housing crisis, rent, rough sleeper, rough sleeping, housing shortage, decent housing',
  },
  {
    means: ['public transport'],
    phrases:
      'bus, bus stop, train, metro, subway, tram, commute, transit, mass transit, train station',
  },
  {
    means: ['land consumption rate to population growth'],
    phrases: 'sprawl, expanding cities, urbanisation, urban expansion',
  },
  {
    means: ['cultural and natural heritage'],
    phrases:
      'museum, monument, historic building, historic site, culture spending, arts, archaeology, preservation, historic preservation, culture',
  },
  {
    means: ['municipal solid waste', 'municipal waste'],
    phrases:
      'trash, garbage, rubbish, refuse, bin, bin collection, landfill, dump, dumpsite, waste collection, household waste, waste disposal, litter, rubbish collection, refuse collection, garbage collection, trash collection, waste management, fly tipping, illegal dumping, incineration',
  },
  {
    means: ['open space for public use', 'open public spaces'],
    phrases: 'park, green space, playground, garden, public square, plaza, recreation area',
  },

  // Goal 12.
  {
    means: ['food waste', 'food loss'],
    phrases:
      'food thrown away, throw away food, wasted food, food wasted, leftover, uneaten food, spoiled food, rotting food, food scraps',
  },
  {
    means: ['electronic waste'],
    phrases:
      'e waste, ewaste, old phone, electronics, old computer, laptop, gadget, appliance, discarded electronics, electrical waste, battery, old electronics, broken phone, tv',
  },
  {
    means: ['hazardous waste'],
    phrases:
      'toxic waste, dangerous waste, industrial waste, toxic chemical, chemical, toxic substance, hazardous material',
  },
  {
    means: ['recycled', 'recycling rate'],
    phrases: 'recycle, reuse, circular economy, composting, scrap metal',
  },
  {
    means: ['companies publishing sustainability reports'],
    phrases:
      'corporate sustainability, company report, esg, csr, corporate responsibility, corporate social responsibility, green company, business sustainability, green business, sustainable business, corporate reporting',
  },
  {
    means: ['sustainable public procurement'],
    phrases:
      'government purchasing, green procurement, public contract, government contract, public purchasing, state purchasing',
  },
  {
    means: ['fossil-fuel subsidies'],
    phrases:
      'petrol subsidy, fuel subsidy, oil subsidy, gas subsidy, coal subsidy, energy subsidy, gasoline subsidy, diesel subsidy, subsidised petrol, subsidised fuel, cheap petrol, cheap fuel, oil and gas subsidies',
  },
  {
    means: ['fossil fuel', 'fuel combustion'],
    phrases: 'petrol, gasoline, diesel, oil, coal, natural gas, oil and gas',
  },
  { means: ['sustainable tourism'], phrases: 'ecotourism, eco tourism, responsible tourism' },

  // Goal 13.
  {
    means: ['climate-specific financial support'],
    phrases:
      'climate money, climate finance, climate fund, climate aid, money for climate, loss and damage, climate reparations, climate cash, climate spending',
  },
  {
    means: ['nationally determined contributions', 'national adaptation plans'],
    phrases:
      'climate plan, climate target, climate pledge, climate policy, climate action, climate commitment, ndc, climate promise, climate goals',
  },

  // Goal 14.
  { means: ['ocean', 'marine'], phrases: 'sea, seawater' },
  {
    means: ['plastic debris', 'beach litter'],
    phrases:
      'plastic, plastic waste, microplastic, plastic bag, plastic bottle, marine litter, ocean trash, ocean garbage, sea pollution, beach rubbish, sea litter',
  },
  {
    means: ['coastal eutrophication'],
    phrases: 'algae, algal bloom, algae bloom, dead zone, red tide, fertiliser runoff',
  },
  { means: ['marine acidity'], phrases: 'acid, acidification' },
  {
    means: ['fish stocks within biologically sustainable levels'],
    phrases:
      'overfishing, too much fishing, declining fish, running out of fish, fish decline, fish population, fish running out, depleted fish, fish numbers, fish left',
  },
  {
    means: ['fisheries', 'fish stocks'],
    phrases:
      'fishing, fisherman, fishermen, fisher, trawler, fishing boat, fishing fleet, fishing industry, seafood',
  },
  {
    means: ['small-scale fisheries'],
    phrases:
      'small scale fishing, artisanal fishing, fishing community, small fishermen, fishing village, fishing rights',
  },
  {
    means: ['illegal unreported and unregulated fishing'],
    phrases: 'illegal fishing, pirate fishing',
  },
  {
    means: ['marine key biodiversity areas protected areas'],
    phrases:
      'marine reserve, marine park, ocean conservation, coral, coral reef, coral bleaching, sea life, marine life, whale, protected seas',
  },
  { means: ['unclos', 'law of the sea'], phrases: 'maritime law, law at sea' },

  // Goal 15.
  {
    means: ['forest area'],
    phrases:
      'deforestation, tree, logging, rainforest, tree cover, woodland, jungle, amazon, clearcutting, cutting down trees, tree felling, forest cover, losing forests, timber, woods',
  },
  {
    means: ['sustainable forest management', 'forest area change rate'],
    phrases: 'reforestation, tree planting, planting trees',
  },
  {
    means: ['biodiversity areas covered by protected areas'],
    phrases:
      'national park, nature reserve, wildlife reserve, protected land, wilderness, nature, conservation, habitat',
  },
  {
    means: ['land that is degraded', 'soil degradation'],
    phrases:
      'desertification, desert, barren land, land degradation, erosion, soil loss, infertile land, soil',
  },
  {
    means: ['red list index'],
    phrases:
      'biodiversity, endangered, endangered species, extinct, dying out, die out, wildlife decline, wildlife loss, disappearing species, vanishing species, animals disappearing, species at risk, bird, insect, bee, animal, rare animal, species',
  },
  {
    means: ['wildlife poached or illicitly trafficked'],
    phrases:
      'poaching, poacher, ivory, rhino horn, rhino, elephant, tiger, wildlife trade, wildlife crime, wildlife smuggling, animal smuggling, animal trafficking, exotic pet, hunting, trophy hunting, bushmeat, illegal wildlife, pangolin',
  },
  { means: ['illicitly trafficked', 'human trafficking'], phrases: 'smuggling, smuggler' },
  {
    means: ['invasive alien species'],
    phrases:
      'invasive species, invasive plant, invasive weed, pest, invasive animal, non native species',
  },

  // Goal 16.
  {
    means: ['intentional homicide'],
    phrases:
      'murder, manslaughter, gun death, gun violence, gun crime, shooting, stabbing, knife crime, violent crime, violent death, killer, homicides, gang violence, assassination',
  },
  {
    means: ['conflict-related deaths'],
    phrases:
      'war, warfare, war death, civilian death, civilians killed, killed in war, armed conflict, battle death, bombing, soldier, war dead, killed in conflict, war casualties, died in war, fighting, conflict, peace',
  },
  {
    means: ['intentional homicide', 'robbery', 'physical assault', 'physical violence'],
    phrases:
      'crime, criminal, crime victim, victim of crime, crime rate, mugging, theft, burglary, stealing, attack, beaten up, assault',
  },
  {
    means: ['feel safe walking alone after dark'],
    phrases:
      'night, walk home at night, safe streets, safety at night, fear of crime, afraid to walk, scared to walk, unsafe streets, neighbourhood safety, street safety, safe neighbourhood',
  },
  {
    means: ['physical punishment psychological aggression by caregivers'],
    phrases:
      'child abuse, smacking, spanking, corporal punishment, hitting children, beating children, children beaten, violent discipline, physical discipline, child cruelty, violence against children, children hit, slapping',
  },
  {
    means: ['victims of human trafficking'],
    phrases: 'modern slavery, slavery, slave, trafficked, people smuggling, human smuggling',
  },
  {
    means: ['police reporting rate'],
    phrases: 'report crime, unreported crime, crime reporting, reported to police',
  },
  {
    means: ['unsentenced detainees', 'prison population'],
    phrases:
      'prison, jail, inmate, behind bars, imprisoned, locked up, incarceration, detention, detained',
  },
  {
    means: ['unsentenced detainees'],
    phrases:
      'awaiting trial, waiting for trial, remand, pretrial, pre trial, without trial, held without trial, not yet convicted, untried prisoner, without charge, before trial',
  },
  {
    means: ['dispute resolution mechanism', 'judiciary'],
    phrases:
      'court, lawyer, legal aid, justice, legal help, legal dispute, lawsuit, justice system, legal problem',
  },
  { means: ['judiciary'], phrases: 'judge, magistrate' },
  {
    means: ['illicit financial flows'],
    phrases:
      'money laundering, dirty money, tax haven, offshore, illegal money, capital flight, tax evasion, tax dodging, illicit money, black money, tax avoidance',
  },
  {
    means: ['seized found or surrendered arms'],
    phrases:
      'gun, weapon, firearm, arms trafficking, gun smuggling, arms trade, illegal weapon, illegal gun, gun trafficking',
  },
  {
    means: ['bribery', 'bribe'],
    phrases: 'bribe, corruption, kickback, backhander, graft, sleaze, embezzlement',
  },
  {
    means: ['government expenditures original approved budget'],
    phrases: 'budget credibility, overspending, stick to the budget, open budget',
  },
  {
    means: ['satisfied public services', 'decision-making is inclusive and responsive'],
    phrases:
      'trust in government, trust in institutions, happy with public services, satisfaction with government, confidence in government, government services, satisfied with services, service quality, good governance, public satisfaction',
  },
  {
    means: ['youth in parliament'],
    phrases:
      'young mp, young politician, youth in politics, young people in parliament, young parliamentarian',
  },
  {
    means: ['positions in the public service'],
    phrases:
      'civil servant, public servant, public sector worker, government employee, government worker, civil service, diversity in government',
  },
  {
    means: ['decision-making is inclusive and responsive'],
    phrases:
      'democracy, democratic, political participation, having a say, political voice, citizen voice, being heard, listened to by government, government listens, say in decisions, say in government',
  },
  {
    means: ['births have been registered'],
    phrases:
      'birth registration, birth certificate, identity papers, id card, identity document, birth record, undocumented children, official identity, birth papers',
  },
  {
    means: ['journalists'],
    phrases:
      'reporter, press freedom, media freedom, free press, free speech, freedom of speech, freedom of expression, press, media, blogger, news media',
  },
  {
    means: ['human rights defenders'],
    phrases: 'activist, environmental defender, campaigner, dissident, whistleblower',
  },
  {
    means: ['public access to information'],
    phrases:
      'freedom of information, right to information, open government, information law, right to know, government transparency, transparency, foi, government secrecy',
  },
  {
    means: ['national human rights institutions'],
    phrases: 'human rights commission, ombudsman, human rights body',
  },

  // Goal 17.
  {
    means: ['tax revenue as a proportion of gdp', 'domestic taxes', 'government revenue'],
    phrases:
      'tax, taxation, taxpayer, tax take, tax collection, tax revenue, government income, state revenue, tax receipts',
  },
  {
    means: ['net official development assistance oecd-dac', 'official development assistance'],
    phrases:
      'foreign aid, overseas aid, aid, international aid, donor, aid spending, aid budget, oda, aid money, humanitarian aid, aid to poor countries, development assistance',
  },
  {
    means: ['official development assistance medical research basic health sectors'],
    phrases: 'medical aid, health aid, aid for health',
  },
  {
    means: ['debt service'],
    phrases:
      'debt repayment, debt burden, loan repayment, debt payment, paying off debt, repay loans, debt crisis, pay back loans, debt servicing',
  },
  {
    means: ['public sector debt', 'external debt stocks', 'debt service'],
    phrases: 'national debt, government debt, public debt, sovereign debt, state debt',
  },
  { means: ['debt service', 'external debt'], phrases: 'debt, foreign debt' },
  {
    means: ['fixed broadband subscriptions'],
    phrases:
      'fast internet, internet speed, home internet, wifi, wi fi, fibre, fiber, internet connection, high speed internet',
  },
  {
    means: ['individuals using the internet'],
    phrases:
      'online, web, internet user, internet access, offline, digital divide, social media, surf the web, web access, connectivity',
  },
  {
    means: ['environmentally sound technologies'],
    phrases: 'green technology, clean tech, green tech, clean technology transfer',
  },
  {
    means: ['exports of goods and services', 'merchandise trade', 'global merchandise exports'],
    phrases:
      'trade, export, import, international trade, trade deficit, trade balance, trade surplus',
  },
  {
    means: ['inflation consumer prices'],
    phrases: 'cost of living, rising prices, price rises, price increase, price',
  },
  {
    means: ['foreign exchange', 'conversion factor local currency'],
    phrases: 'exchange rate, currency',
  },
  { means: ['broad money'], phrases: 'money supply' },
  {
    means: ['cash surplus deficit'],
    phrases: 'budget deficit, deficit, fiscal deficit, budget surplus',
  },
  {
    means: ['total reserves in months of imports'],
    phrases: 'currency reserves, gold reserves',
  },
  { means: ['private grants'], phrases: 'philanthropy, charitable giving' },
  {
    means: ['public-private partnerships', 'private finance'],
    phrases: 'public private partnership, ppps, private finance, private investment',
  },
  {
    means: [
      'national statistical plans',
      'national statistical legislation',
      'statistical performance',
    ],
    phrases: 'statistics office, national statistics, data quality, statistician',
  },
  {
    means: ['population and housing census'],
    phrases: 'headcount, population count, counting the population, population survey',
  },
  {
    means: ['death registration'],
    phrases: 'death certificate, registered death, recording deaths, death records',
  },
];

export const SYNONYMS: readonly SynonymRow[] = GROUPS.flatMap(({ means, phrases }) =>
  phrases.split(', ').map((phrase) => ({ means, phrase })),
);
