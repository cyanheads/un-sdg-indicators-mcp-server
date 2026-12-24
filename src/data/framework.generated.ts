/**
 * @fileoverview The global indicator framework: goals, targets and indicators in numeric order.
 *
 * Written by `scripts/build-reference-data.ts` from https://unstats.un.org/sdgs/metadata/,
 * retrieved 2026-12-23.
 *
 * @module data/framework.generated
 */

import type { GoalRow, IndicatorRow, TargetRow } from './types.js';

export const GOALS: readonly GoalRow[] = [
  { goal: 1, title: 'End poverty in all its forms everywhere' },
  {
    goal: 2,
    title:
      'End hunger, achieve food security and improved nutrition and promote sustainable agriculture',
  },
  { goal: 3, title: 'Ensure healthy lives and promote well-being for all at all ages' },
  {
    goal: 4,
    title:
      'Ensure inclusive and equitable quality education and promote lifelong learning opportunities for all',
  },
  { goal: 5, title: 'Achieve gender equality and empower all women and girls' },
  {
    goal: 6,
    title: 'Ensure availability and sustainable management of water and sanitation for all',
  },
  {
    goal: 7,
    title: 'Ensure access to affordable, reliable, sustainable and modern energy for all',
  },
  {
    goal: 8,
    title:
      'Promote sustained, inclusive and sustainable economic growth, full and productive employment and decent work for all',
  },
  {
    goal: 9,
    title:
      'Build resilient infrastructure, promote inclusive and sustainable industrialization and foster innovation',
  },
  { goal: 10, title: 'Reduce inequality within and among countries' },
  {
    goal: 11,
    title: 'Make cities and human settlements inclusive, safe, resilient and sustainable',
  },
  { goal: 12, title: 'Ensure sustainable consumption and production patterns' },
  { goal: 13, title: 'Take urgent action to combat climate change and its impacts' },
  {
    goal: 14,
    title:
      'Conserve and sustainably use the oceans, seas and marine resources for sustainable development',
  },
  {
    goal: 15,
    title:
      'Protect, restore and promote sustainable use of terrestrial ecosystems, sustainably manage forests, combat desertification, and halt and reverse land degradation and halt biodiversity loss',
  },
  {
    goal: 16,
    title:
      'Promote peaceful and inclusive societies for sustainable development, provide access to justice for all and build effective, accountable and inclusive institutions at all levels',
  },
  {
    goal: 17,
    title:
      'Strengthen the means of implementation and revitalize the Global Partnership for Sustainable Development',
  },
];

export const TARGETS: readonly TargetRow[] = [
  {
    goal: 1,
    target: '1.1',
    title:
      'By 2030, eradicate extreme poverty for all people everywhere, currently measured as people living on less than $1.25 a day',
  },
  {
    goal: 1,
    target: '1.2',
    title:
      'By 2030, reduce at least by half the proportion of men, women and children of all ages living in poverty in all its dimensions according to national definitions',
  },
  {
    goal: 1,
    target: '1.3',
    title:
      'Implement nationally appropriate social protection systems and measures for all, including floors, and by 2030 achieve substantial coverage of the poor and the vulnerable',
  },
  {
    goal: 1,
    target: '1.4',
    title:
      'By 2030, ensure that all men and women, in particular the poor and the vulnerable, have equal rights to economic resources, as well as access to basic services, ownership and control over land and other forms of property, inheritance, natural resources, appropriate new technology and financial services, including microfinance',
  },
  {
    goal: 1,
    target: '1.5',
    title:
      'By 2030, build the resilience of the poor and those in vulnerable situations and reduce their exposure and vulnerability to climate-related extreme events and other economic, social and environmental shocks and disasters',
  },
  {
    goal: 1,
    target: '1.a',
    title:
      'Ensure significant mobilization of resources from a variety of sources, including through enhanced development cooperation, in order to provide adequate and predictable means for developing countries, in particular least developed countries, to implement programmes and policies to end poverty in all its dimensions',
  },
  {
    goal: 1,
    target: '1.b',
    title:
      'Create sound policy frameworks at the national, regional and international levels, based on pro-poor and gender-sensitive development strategies, to support accelerated investment in poverty eradication actions',
  },
  {
    goal: 2,
    target: '2.1',
    title:
      'By 2030, end hunger and ensure access by all people, in particular the poor and people in vulnerable situations, including infants, to safe, nutritious and sufficient food all year round',
  },
  {
    goal: 2,
    target: '2.2',
    title:
      'By 2030, end all forms of malnutrition, including achieving, by 2025, the internationally agreed targets on stunting and wasting in children under 5 years of age, and address the nutritional needs of adolescent girls, pregnant and lactating women and older persons',
  },
  {
    goal: 2,
    target: '2.3',
    title:
      'By 2030, double the agricultural productivity and incomes of small-scale food producers, in particular women, indigenous peoples, family farmers, pastoralists and fishers, including through secure and equal access to land, other productive resources and inputs, knowledge, financial services, markets and opportunities for value addition and non-farm employment',
  },
  {
    goal: 2,
    target: '2.4',
    title:
      'By 2030, ensure sustainable food production systems and implement resilient agricultural practices that increase productivity and production, that help maintain ecosystems, that strengthen capacity for adaptation to climate change, extreme weather, drought, flooding and other disasters and that progressively improve land and soil quality',
  },
  {
    goal: 2,
    target: '2.5',
    title:
      'By 2020, maintain the genetic diversity of seeds, cultivated plants and farmed and domesticated animals and their related wild species, including through soundly managed and diversified seed and plant banks at the national, regional and international levels, and promote access to and fair and equitable sharing of benefits arising from the utilization of genetic resources and associated traditional knowledge, as internationally agreed',
  },
  {
    goal: 2,
    target: '2.a',
    title:
      'Increase investment, including through enhanced international cooperation, in rural infrastructure, agricultural research and extension services, technology development and plant and livestock gene banks in order to enhance agricultural productive capacity in developing countries, in particular least developed countries',
  },
  {
    goal: 2,
    target: '2.b',
    title:
      'Correct and prevent trade restrictions and distortions in world agricultural markets, including through the parallel elimination of all forms of agricultural export subsidies and all export measures with equivalent effect, in accordance with the mandate of the Doha Development Round',
  },
  {
    goal: 2,
    target: '2.c',
    title:
      'Adopt measures to ensure the proper functioning of food commodity markets and their derivatives and facilitate timely access to market information, including on food reserves, in order to help limit extreme food price volatility',
  },
  {
    goal: 3,
    target: '3.1',
    title:
      'By 2030, reduce the global maternal mortality ratio to less than 70 per 100,000 live births',
  },
  {
    goal: 3,
    target: '3.2',
    title:
      'By 2030, end preventable deaths of newborns and children under 5 years of age, with all countries aiming to reduce neonatal mortality to at least as low as 12 per 1,000 live births and under-5 mortality to at least as low as 25 per 1,000 live births',
  },
  {
    goal: 3,
    target: '3.3',
    title:
      'By 2030, end the epidemics of AIDS, tuberculosis, malaria and neglected tropical diseases and combat hepatitis, water-borne diseases and other communicable diseases',
  },
  {
    goal: 3,
    target: '3.4',
    title:
      'By 2030, reduce by one third premature mortality from non-communicable diseases through prevention and treatment and promote mental health and well-being',
  },
  {
    goal: 3,
    target: '3.5',
    title:
      'Strengthen the prevention and treatment of substance abuse, including narcotic drug abuse and harmful use of alcohol',
  },
  {
    goal: 3,
    target: '3.6',
    title: 'By 2020, halve the number of global deaths and injuries from road traffic accidents',
  },
  {
    goal: 3,
    target: '3.7',
    title:
      'By 2030, ensure universal access to sexual and reproductive health-care services, including for family planning, information and education, and the integration of reproductive health into national strategies and programmes',
  },
  {
    goal: 3,
    target: '3.8',
    title:
      'Achieve universal health coverage, including financial risk protection, access to quality essential health-care services and access to safe, effective, quality and affordable essential medicines and vaccines for all',
  },
  {
    goal: 3,
    target: '3.9',
    title:
      'By 2030, substantially reduce the number of deaths and illnesses from hazardous chemicals and air, water and soil pollution and contamination',
  },
  {
    goal: 3,
    target: '3.a',
    title:
      'Strengthen the implementation of the World Health Organization Framework Convention on Tobacco Control in all countries, as appropriate',
  },
  {
    goal: 3,
    target: '3.b',
    title:
      'Support the research and development of vaccines and medicines for the communicable and non-communicable diseases that primarily affect developing countries, provide access to affordable essential medicines and vaccines, in accordance with the Doha Declaration on the TRIPS Agreement and Public Health, which affirms the right of developing countries to use to the full the provisions in the Agreement on Trade-Related Aspects of Intellectual Property Rights regarding flexibilities to protect public health, and, in particular, provide access to medicines for all',
  },
  {
    goal: 3,
    target: '3.c',
    title:
      'Substantially increase health financing and the recruitment, development, training and retention of the health workforce in developing countries, especially in least developed countries and small island developing States',
  },
  {
    goal: 3,
    target: '3.d',
    title:
      'Strengthen the capacity of all countries, in particular developing countries, for early warning, risk reduction and management of national and global health risks',
  },
  {
    goal: 4,
    target: '4.1',
    title:
      'By 2030, ensure that all girls and boys complete free, equitable and quality primary and secondary education leading to relevant and effective learning outcomes',
  },
  {
    goal: 4,
    target: '4.2',
    title:
      'By 2030, ensure that all girls and boys have access to quality early childhood development, care and pre-primary education so that they are ready for primary education',
  },
  {
    goal: 4,
    target: '4.3',
    title:
      'By 2030, ensure equal access for all women and men to affordable and quality technical, vocational and tertiary education, including university',
  },
  {
    goal: 4,
    target: '4.4',
    title:
      'By 2030, substantially increase the number of youth and adults who have relevant skills, including technical and vocational skills, for employment, decent jobs and entrepreneurship',
  },
  {
    goal: 4,
    target: '4.5',
    title:
      'By 2030, eliminate gender disparities in education and ensure equal access to all levels of education and vocational training for the vulnerable, including persons with disabilities, indigenous peoples and children in vulnerable situations',
  },
  {
    goal: 4,
    target: '4.6',
    title:
      'By 2030, ensure that all youth and a substantial proportion of adults, both men and women, achieve literacy and numeracy',
  },
  {
    goal: 4,
    target: '4.7',
    title:
      'By 2030, ensure that all learners acquire the knowledge and skills needed to promote sustainable development, including, among others, through education for sustainable development and sustainable lifestyles, human rights, gender equality, promotion of a culture of peace and non-violence, global citizenship and appreciation of cultural diversity and of culture’s contribution to sustainable development',
  },
  {
    goal: 4,
    target: '4.a',
    title:
      'Build and upgrade education facilities that are child, disability and gender sensitive and provide safe, non-violent, inclusive and effective learning environments for all',
  },
  {
    goal: 4,
    target: '4.b',
    title:
      'By 2020, substantially expand globally the number of scholarships available to developing countries, in particular least developed countries, small island developing States and African countries, for enrolment in higher education, including vocational training and information and communications technology, technical, engineering and scientific programmes, in developed countries and other developing countries',
  },
  {
    goal: 4,
    target: '4.c',
    title:
      'By 2030, substantially increase the supply of qualified teachers, including through international cooperation for teacher training in developing countries, especially least developed countries and small island developing States',
  },
  {
    goal: 5,
    target: '5.1',
    title: 'End all forms of discrimination against all women and girls everywhere',
  },
  {
    goal: 5,
    target: '5.2',
    title:
      'Eliminate all forms of violence against all women and girls in the public and private spheres, including trafficking and sexual and other types of exploitation',
  },
  {
    goal: 5,
    target: '5.3',
    title:
      'Eliminate all harmful practices, such as child, early and forced marriage and female genital mutilation',
  },
  {
    goal: 5,
    target: '5.4',
    title:
      'Recognize and value unpaid care and domestic work through the provision of public services, infrastructure and social protection policies and the promotion of shared responsibility within the household and the family as nationally appropriate',
  },
  {
    goal: 5,
    target: '5.5',
    title:
      'Ensure women’s full and effective participation and equal opportunities for leadership at all levels of decision-making in political, economic and public life',
  },
  {
    goal: 5,
    target: '5.6',
    title:
      'Ensure universal access to sexual and reproductive health and reproductive rights as agreed in accordance with the Programme of Action of the International Conference on Population and Development and the Beijing Platform for Action and the outcome documents of their review conferences',
  },
  {
    goal: 5,
    target: '5.a',
    title:
      'Undertake reforms to give women equal rights to economic resources, as well as access to ownership and control over land and other forms of property, financial services, inheritance and natural resources, in accordance with national laws',
  },
  {
    goal: 5,
    target: '5.b',
    title:
      'Enhance the use of enabling technology, in particular information and communications technology, to promote the empowerment of women',
  },
  {
    goal: 5,
    target: '5.c',
    title:
      'Adopt and strengthen sound policies and enforceable legislation for the promotion of gender equality and the empowerment of all women and girls at all levels',
  },
  {
    goal: 6,
    target: '6.1',
    title:
      'By 2030, achieve universal and equitable access to safe and affordable drinking water for all',
  },
  {
    goal: 6,
    target: '6.2',
    title:
      'By 2030, achieve access to adequate and equitable sanitation and hygiene for all and end open defecation, paying special attention to the needs of women and girls and those in vulnerable situations',
  },
  {
    goal: 6,
    target: '6.3',
    title:
      'By 2030, improve water quality by reducing pollution, eliminating dumping and minimizing release of hazardous chemicals and materials, halving the proportion of untreated wastewater and substantially increasing recycling and safe reuse globally',
  },
  {
    goal: 6,
    target: '6.4',
    title:
      'By 2030, substantially increase water-use efficiency across all sectors and ensure sustainable withdrawals and supply of freshwater to address water scarcity and substantially reduce the number of people suffering from water scarcity',
  },
  {
    goal: 6,
    target: '6.5',
    title:
      'By 2030, implement integrated water resources management at all levels, including through transboundary cooperation as appropriate',
  },
  {
    goal: 6,
    target: '6.6',
    title:
      'By 2020, protect and restore water-related ecosystems, including mountains, forests, wetlands, rivers, aquifers and lakes',
  },
  {
    goal: 6,
    target: '6.a',
    title:
      'By 2030, expand international cooperation and capacity-building support to developing countries in water- and sanitation-related activities and programmes, including water harvesting, desalination, water efficiency, wastewater treatment, recycling and reuse technologies',
  },
  {
    goal: 6,
    target: '6.b',
    title:
      'Support and strengthen the participation of local communities in improving water and sanitation management',
  },
  {
    goal: 7,
    target: '7.1',
    title: 'By 2030, ensure universal access to affordable, reliable and modern energy services',
  },
  {
    goal: 7,
    target: '7.2',
    title: 'By 2030, increase substantially the share of renewable energy in the global energy mix',
  },
  {
    goal: 7,
    target: '7.3',
    title: 'By 2030, double the global rate of improvement in energy efficiency',
  },
  {
    goal: 7,
    target: '7.a',
    title:
      'By 2030, enhance international cooperation to facilitate access to clean energy research and technology, including renewable energy, energy efficiency and advanced and cleaner fossil-fuel technology, and promote investment in energy infrastructure and clean energy technology',
  },
  {
    goal: 7,
    target: '7.b',
    title:
      'By 2030, expand infrastructure and upgrade technology for supplying modern and sustainable energy services for all in developing countries, in particular least developed countries, small island developing States and landlocked developing countries, in accordance with their respective programmes of support',
  },
  {
    goal: 8,
    target: '8.1',
    title:
      'Sustain per capita economic growth in accordance with national circumstances and, in particular, at least 7 per cent gross domestic product growth per annum in the least developed countries',
  },
  {
    goal: 8,
    target: '8.2',
    title:
      'Achieve higher levels of economic productivity through diversification, technological upgrading and innovation, including through a focus on high-value added and labour-intensive sectors',
  },
  {
    goal: 8,
    target: '8.3',
    title:
      'Promote development-oriented policies that support productive activities, decent job creation, entrepreneurship, creativity and innovation, and encourage the formalization and growth of micro-, small- and medium-sized enterprises, including through access to financial services',
  },
  {
    goal: 8,
    target: '8.4',
    title:
      'Improve progressively, through 2030, global resource efficiency in consumption and production and endeavour to decouple economic growth from environmental degradation, in accordance with the 10-Year Framework of Programmes on Sustainable Consumption and Production, with developed countries taking the lead',
  },
  {
    goal: 8,
    target: '8.5',
    title:
      'By 2030, achieve full and productive employment and decent work for all women and men, including for young people and persons with disabilities, and equal pay for work of equal value',
  },
  {
    goal: 8,
    target: '8.6',
    title:
      'By 2020, substantially reduce the proportion of youth not in employment, education or training',
  },
  {
    goal: 8,
    target: '8.7',
    title:
      'Take immediate and effective measures to eradicate forced labour, end modern slavery and human trafficking and secure the prohibition and elimination of the worst forms of child labour, including recruitment and use of child soldiers, and by 2025 end child labour in all its forms',
  },
  {
    goal: 8,
    target: '8.8',
    title:
      'Protect labour rights and promote safe and secure working environments for all workers, including migrant workers, in particular women migrants, and those in precarious employment',
  },
  {
    goal: 8,
    target: '8.9',
    title:
      'By 2030, devise and implement policies to promote sustainable tourism that creates jobs and promotes local culture and products',
  },
  {
    goal: 8,
    target: '8.10',
    title:
      'Strengthen the capacity of domestic financial institutions to encourage and expand access to banking, insurance and financial services for all',
  },
  {
    goal: 8,
    target: '8.a',
    title:
      'Increase Aid for Trade support for developing countries, in particular least developed countries, including through the Enhanced Integrated Framework for Trade-related Technical Assistance to Least Developed Countries',
  },
  {
    goal: 8,
    target: '8.b',
    title:
      'By 2020, develop and operationalize a global strategy for youth employment and implement the Global Jobs Pact of the International Labour Organization',
  },
  {
    goal: 9,
    target: '9.1',
    title:
      'Develop quality, reliable, sustainable and resilient infrastructure, including regional and transborder infrastructure, to support economic development and human well-being, with a focus on affordable and equitable access for all',
  },
  {
    goal: 9,
    target: '9.2',
    title:
      'Promote inclusive and sustainable industrialization and, by 2030, significantly raise industry’s share of employment and gross domestic product, in line with national circumstances, and double its share in least developed countries',
  },
  {
    goal: 9,
    target: '9.3',
    title:
      'Increase the access of small-scale industrial and other enterprises, in particular in developing countries, to financial services, including affordable credit, and their integration into value chains and markets',
  },
  {
    goal: 9,
    target: '9.4',
    title:
      'By 2030, upgrade infrastructure and retrofit industries to make them sustainable, with increased resource-use efficiency and greater adoption of clean and environmentally sound technologies and industrial processes, with all countries taking action in accordance with their respective capabilities',
  },
  {
    goal: 9,
    target: '9.5',
    title:
      'Enhance scientific research, upgrade the technological capabilities of industrial sectors in all countries, in particular developing countries, including, by 2030, encouraging innovation and substantially increasing the number of research and development workers per 1 million people and public and private research and development spending',
  },
  {
    goal: 9,
    target: '9.a',
    title:
      'Facilitate sustainable and resilient infrastructure development in developing countries through enhanced financial, technological and technical support to African countries, least developed countries, landlocked developing countries and small island developing States',
  },
  {
    goal: 9,
    target: '9.b',
    title:
      'Support domestic technology development, research and innovation in developing countries, including by ensuring a conducive policy environment for, inter alia, industrial diversification and value addition to commodities',
  },
  {
    goal: 9,
    target: '9.c',
    title:
      'Significantly increase access to information and communications technology and strive to provide universal and affordable access to the Internet in least developed countries by 2020',
  },
  {
    goal: 10,
    target: '10.1',
    title:
      'By 2030, progressively achieve and sustain income growth of the bottom 40 per cent of the population at a rate higher than the national average',
  },
  {
    goal: 10,
    target: '10.2',
    title:
      'By 2030, empower and promote the social, economic and political inclusion of all, irrespective of age, sex, disability, race, ethnicity, origin, religion or economic or other status',
  },
  {
    goal: 10,
    target: '10.3',
    title:
      'Ensure equal opportunity and reduce inequalities of outcome, including by eliminating discriminatory laws, policies and practices and promoting appropriate legislation, policies and action in this regard',
  },
  {
    goal: 10,
    target: '10.4',
    title:
      'Adopt policies, especially fiscal, wage and social protection policies, and progressively achieve greater equality',
  },
  {
    goal: 10,
    target: '10.5',
    title:
      'Improve the regulation and monitoring of global financial markets and institutions and strengthen the implementation of such regulations',
  },
  {
    goal: 10,
    target: '10.6',
    title:
      'Ensure enhanced representation and voice for developing countries in decision-making in global international economic and financial institutions in order to deliver more effective, credible, accountable and legitimate institutions',
  },
  {
    goal: 10,
    target: '10.7',
    title:
      'Facilitate orderly, safe, regular and responsible migration and mobility of people, including through the implementation of planned and well-managed migration policies',
  },
  {
    goal: 10,
    target: '10.a',
    title:
      'Implement the principle of special and differential treatment for developing countries, in particular least developed countries, in accordance with World Trade Organization agreements',
  },
  {
    goal: 10,
    target: '10.b',
    title:
      'Encourage official development assistance and financial flows, including foreign direct investment, to States where the need is greatest, in particular least developed countries, African countries, small island developing States and landlocked developing countries, in accordance with their national plans and programmes',
  },
  {
    goal: 10,
    target: '10.c',
    title:
      'By 2030, reduce to less than 3 per cent the transaction costs of migrant remittances and eliminate remittance corridors with costs higher than 5 per cent',
  },
  {
    goal: 11,
    target: '11.1',
    title:
      'By 2030, ensure access for all to adequate, safe and affordable housing and basic services and upgrade slums',
  },
  {
    goal: 11,
    target: '11.2',
    title:
      'By 2030, provide access to safe, affordable, accessible and sustainable transport systems for all, improving road safety, notably by expanding public transport, with special attention to the needs of those in vulnerable situations, women, children, persons with disabilities and older persons',
  },
  {
    goal: 11,
    target: '11.3',
    title:
      'By 2030, enhance inclusive and sustainable urbanization and capacity for participatory, integrated and sustainable human settlement planning and management in all countries',
  },
  {
    goal: 11,
    target: '11.4',
    title: 'Strengthen efforts to protect and safeguard the world’s cultural and natural heritage',
  },
  {
    goal: 11,
    target: '11.5',
    title:
      'By 2030, significantly reduce the number of deaths and the number of people affected and substantially decrease the direct economic losses relative to global gross domestic product caused by disasters, including water-related disasters, with a focus on protecting the poor and people in vulnerable situations',
  },
  {
    goal: 11,
    target: '11.6',
    title:
      'By 2030, reduce the adverse per capita environmental impact of cities, including by paying special attention to air quality and municipal and other waste management',
  },
  {
    goal: 11,
    target: '11.7',
    title:
      'By 2030, provide universal access to safe, inclusive and accessible, green and public spaces, in particular for women and children, older persons and persons with disabilities',
  },
  {
    goal: 11,
    target: '11.a',
    title:
      'Support positive economic, social and environmental links between urban, peri-urban and rural areas by strengthening national and regional development planning',
  },
  {
    goal: 11,
    target: '11.b',
    title:
      'By 2020, substantially increase the number of cities and human settlements adopting and implementing integrated policies and plans towards inclusion, resource efficiency, mitigation and adaptation to climate change, resilience to disasters, and develop and implement, in line with the Sendai Framework for Disaster Risk Reduction 2015–2030, holistic disaster risk management at all levels',
  },
  {
    goal: 11,
    target: '11.c',
    title:
      'Support least developed countries, including through financial and technical assistance, in building sustainable and resilient buildings utilizing local materials',
  },
  {
    goal: 12,
    target: '12.1',
    title:
      'Implement the 10-Year Framework of Programmes on Sustainable Consumption and Production Patterns, all countries taking action, with developed countries taking the lead, taking into account the development and capabilities of developing countries',
  },
  {
    goal: 12,
    target: '12.2',
    title: 'By 2030, achieve the sustainable management and efficient use of natural resources',
  },
  {
    goal: 12,
    target: '12.3',
    title:
      'By 2030, halve per capita global food waste at the retail and consumer levels and reduce food losses along production and supply chains, including post-harvest losses',
  },
  {
    goal: 12,
    target: '12.4',
    title:
      'By 2020, achieve the environmentally sound management of chemicals and all wastes throughout their life cycle, in accordance with agreed international frameworks, and significantly reduce their release to air, water and soil in order to minimize their adverse impacts on human health and the environment',
  },
  {
    goal: 12,
    target: '12.5',
    title:
      'By 2030, substantially reduce waste generation through prevention, reduction, recycling and reuse',
  },
  {
    goal: 12,
    target: '12.6',
    title:
      'Encourage companies, especially large and transnational companies, to adopt sustainable practices and to integrate sustainability information into their reporting cycle',
  },
  {
    goal: 12,
    target: '12.7',
    title:
      'Promote public procurement practices that are sustainable, in accordance with national policies and priorities',
  },
  {
    goal: 12,
    target: '12.8',
    title:
      'By 2030, ensure that people everywhere have the relevant information and awareness for sustainable development and lifestyles in harmony with nature',
  },
  {
    goal: 12,
    target: '12.a',
    title:
      'Support developing countries to strengthen their scientific and technological capacity to move towards more sustainable patterns of consumption and production',
  },
  {
    goal: 12,
    target: '12.b',
    title:
      'Develop and implement tools to monitor sustainable development impacts for sustainable tourism that creates jobs and promotes local culture and products',
  },
  {
    goal: 12,
    target: '12.c',
    title:
      'Rationalize inefficient fossil-fuel subsidies that encourage wasteful consumption by removing market distortions, in accordance with national circumstances, including by restructuring taxation and phasing out those harmful subsidies, where they exist, to reflect their environmental impacts, taking fully into account the specific needs and conditions of developing countries and minimizing the possible adverse impacts on their development in a manner that protects the poor and the affected communities',
  },
  {
    goal: 13,
    target: '13.1',
    title:
      'Strengthen resilience and adaptive capacity to climate-related hazards and natural disasters in all countries',
  },
  {
    goal: 13,
    target: '13.2',
    title: 'Integrate climate change measures into national policies, strategies and planning',
  },
  {
    goal: 13,
    target: '13.3',
    title:
      'Improve education, awareness-raising and human and institutional capacity on climate change mitigation, adaptation, impact reduction and early warning',
  },
  {
    goal: 13,
    target: '13.a',
    title:
      'Implement the commitment undertaken by developed-country parties to the United Nations Framework Convention on Climate Change to a goal of mobilizing jointly $100 billion annually by 2020 from all sources to address the needs of developing countries in the context of meaningful mitigation actions and transparency on implementation and fully operationalize the Green Climate Fund through its capitalization as soon as possible',
  },
  {
    goal: 13,
    target: '13.b',
    title:
      'Promote mechanisms for raising capacity for effective climate change-related planning and management in least developed countries and small island developing States, including focusing on women, youth and local and marginalized communities',
  },
  {
    goal: 14,
    target: '14.1',
    title:
      'By 2025, prevent and significantly reduce marine pollution of all kinds, in particular from land-based activities, including marine debris and nutrient pollution',
  },
  {
    goal: 14,
    target: '14.2',
    title:
      'By 2020, sustainably manage and protect marine and coastal ecosystems to avoid significant adverse impacts, including by strengthening their resilience, and take action for their restoration in order to achieve healthy and productive oceans',
  },
  {
    goal: 14,
    target: '14.3',
    title:
      'Minimize and address the impacts of ocean acidification, including through enhanced scientific cooperation at all levels',
  },
  {
    goal: 14,
    target: '14.4',
    title:
      'By 2020, effectively regulate harvesting and end overfishing, illegal, unreported and unregulated fishing and destructive fishing practices and implement science-based management plans, in order to restore fish stocks in the shortest time feasible, at least to levels that can produce maximum sustainable yield as determined by their biological characteristics',
  },
  {
    goal: 14,
    target: '14.5',
    title:
      'By 2020, conserve at least 10 per cent of coastal and marine areas, consistent with national and international law and based on the best available scientific information',
  },
  {
    goal: 14,
    target: '14.6',
    title:
      'By 2020, prohibit certain forms of fisheries subsidies which contribute to overcapacity and overfishing, eliminate subsidies that contribute to illegal, unreported and unregulated fishing and refrain from introducing new such subsidies, recognizing that appropriate and effective special and differential treatment for developing and least developed countries should be an integral part of the World Trade Organization fisheries subsidies negotiation',
  },
  {
    goal: 14,
    target: '14.7',
    title:
      'By 2030, increase the economic benefits to small island developing States and least developed countries from the sustainable use of marine resources, including through sustainable management of fisheries, aquaculture and tourism',
  },
  {
    goal: 14,
    target: '14.a',
    title:
      'Increase scientific knowledge, develop research capacity and transfer marine technology, taking into account the Intergovernmental Oceanographic Commission Criteria and Guidelines on the Transfer of Marine Technology, in order to improve ocean health and to enhance the contribution of marine biodiversity to the development of developing countries, in particular small island developing States and least developed countries',
  },
  {
    goal: 14,
    target: '14.b',
    title: 'Provide access for small-scale artisanal fishers to marine resources and markets',
  },
  {
    goal: 14,
    target: '14.c',
    title:
      'Enhance the conservation and sustainable use of oceans and their resources by implementing international law as reflected in the United Nations Convention on the Law of the Sea, which provides the legal framework for the conservation and sustainable use of oceans and their resources, as recalled in paragraph 158 of “The future we want”',
  },
  {
    goal: 15,
    target: '15.1',
    title:
      'By 2020, ensure the conservation, restoration and sustainable use of terrestrial and inland freshwater ecosystems and their services, in particular forests, wetlands, mountains and drylands, in line with obligations under international agreements',
  },
  {
    goal: 15,
    target: '15.2',
    title:
      'By 2020, promote the implementation of sustainable management of all types of forests, halt deforestation, restore degraded forests and substantially increase afforestation and reforestation globally',
  },
  {
    goal: 15,
    target: '15.3',
    title:
      'By 2030, combat desertification, restore degraded land and soil, including land affected by desertification, drought and floods, and strive to achieve a land degradation-neutral world',
  },
  {
    goal: 15,
    target: '15.4',
    title:
      'By 2030, ensure the conservation of mountain ecosystems, including their biodiversity, in order to enhance their capacity to provide benefits that are essential for sustainable development',
  },
  {
    goal: 15,
    target: '15.5',
    title:
      'Take urgent and significant action to reduce the degradation of natural habitats, halt the loss of biodiversity and, by 2020, protect and prevent the extinction of threatened species',
  },
  {
    goal: 15,
    target: '15.6',
    title:
      'Promote fair and equitable sharing of the benefits arising from the utilization of genetic resources and promote appropriate access to such resources, as internationally agreed',
  },
  {
    goal: 15,
    target: '15.7',
    title:
      'Take urgent action to end poaching and trafficking of protected species of flora and fauna and address both demand and supply of illegal wildlife products',
  },
  {
    goal: 15,
    target: '15.8',
    title:
      'By 2020, introduce measures to prevent the introduction and significantly reduce the impact of invasive alien species on land and water ecosystems and control or eradicate the priority species',
  },
  {
    goal: 15,
    target: '15.9',
    title:
      'By 2020, integrate ecosystem and biodiversity values into national and local planning, development processes, poverty reduction strategies and accounts',
  },
  {
    goal: 15,
    target: '15.a',
    title:
      'Mobilize and significantly increase financial resources from all sources to conserve and sustainably use biodiversity and ecosystems',
  },
  {
    goal: 15,
    target: '15.b',
    title:
      'Mobilize significant resources from all sources and at all levels to finance sustainable forest management and provide adequate incentives to developing countries to advance such management, including for conservation and reforestation',
  },
  {
    goal: 15,
    target: '15.c',
    title:
      'Enhance global support for efforts to combat poaching and trafficking of protected species, including by increasing the capacity of local communities to pursue sustainable livelihood opportunities',
  },
  {
    goal: 16,
    target: '16.1',
    title: 'Significantly reduce all forms of violence and related death rates everywhere',
  },
  {
    goal: 16,
    target: '16.2',
    title:
      'End abuse, exploitation, trafficking and all forms of violence against and torture of children',
  },
  {
    goal: 16,
    target: '16.3',
    title:
      'Promote the rule of law at the national and international levels and ensure equal access to justice for all',
  },
  {
    goal: 16,
    target: '16.4',
    title:
      'By 2030, significantly reduce illicit financial and arms flows, strengthen the recovery and return of stolen assets and combat all forms of organized crime',
  },
  {
    goal: 16,
    target: '16.5',
    title: 'Substantially reduce corruption and bribery in all their forms',
  },
  {
    goal: 16,
    target: '16.6',
    title: 'Develop effective, accountable and transparent institutions at all levels',
  },
  {
    goal: 16,
    target: '16.7',
    title:
      'Ensure responsive, inclusive, participatory and representative decision-making at all levels',
  },
  {
    goal: 16,
    target: '16.8',
    title:
      'Broaden and strengthen the participation of developing countries in the institutions of global governance',
  },
  {
    goal: 16,
    target: '16.9',
    title: 'By 2030, provide legal identity for all, including birth registration',
  },
  {
    goal: 16,
    target: '16.10',
    title:
      'Ensure public access to information and protect fundamental freedoms, in accordance with national legislation and international agreements',
  },
  {
    goal: 16,
    target: '16.a',
    title:
      'Strengthen relevant national institutions, including through international cooperation, for building capacity at all levels, in particular in developing countries, to prevent violence and combat terrorism and crime',
  },
  {
    goal: 16,
    target: '16.b',
    title: 'Promote and enforce non-discriminatory laws and policies for sustainable development',
  },
  {
    goal: 17,
    target: '17.1',
    title:
      'Strengthen domestic resource mobilization, including through international support to developing countries, to improve domestic capacity for tax and other revenue collection',
  },
  {
    goal: 17,
    target: '17.2',
    title:
      'Developed countries to implement fully their official development assistance commitments, including the commitment by many developed countries to achieve the target of 0.7 per cent of gross national income for official development assistance (ODA/GNI) to developing countries and 0.15 to 0.20 per cent of ODA/GNI to least developed countries; ODA providers are encouraged to consider setting a target to provide at least 0.20 per cent of ODA/GNI to least developed countries',
  },
  {
    goal: 17,
    target: '17.3',
    title: 'Mobilize additional financial resources for developing countries from multiple sources',
  },
  {
    goal: 17,
    target: '17.4',
    title:
      'Assist developing countries in attaining long-term debt sustainability through coordinated policies aimed at fostering debt financing, debt relief and debt restructuring, as appropriate, and address the external debt of highly indebted poor countries to reduce debt distress',
  },
  {
    goal: 17,
    target: '17.5',
    title: 'Adopt and implement investment promotion regimes for least developed countries',
  },
  {
    goal: 17,
    target: '17.6',
    title:
      'Enhance North-South, South-South and triangular regional and international cooperation on and access to science, technology and innovation and enhance knowledge-sharing on mutually agreed terms, including through improved coordination among existing mechanisms, in particular at the United Nations level, and through a global technology facilitation mechanism',
  },
  {
    goal: 17,
    target: '17.7',
    title:
      'Promote the development, transfer, dissemination and diffusion of environmentally sound technologies to developing countries on favourable terms, including on concessional and preferential terms, as mutually agreed',
  },
  {
    goal: 17,
    target: '17.8',
    title:
      'Fully operationalize the technology bank and science, technology and innovation capacity-building mechanism for least developed countries by 2017 and enhance the use of enabling technology, in particular information and communications technology',
  },
  {
    goal: 17,
    target: '17.9',
    title:
      'Enhance international support for implementing effective and targeted capacity-building in developing countries to support national plans to implement all the Sustainable Development Goals, including through North-South, South-South and triangular cooperation',
  },
  {
    goal: 17,
    target: '17.10',
    title:
      'Promote a universal, rules-based, open, non-discriminatory and equitable multilateral trading system under the World Trade Organization, including through the conclusion of negotiations under its Doha Development Agenda',
  },
  {
    goal: 17,
    target: '17.11',
    title:
      'Significantly increase the exports of developing countries, in particular with a view to doubling the least developed countries’ share of global exports by 2020',
  },
  {
    goal: 17,
    target: '17.12',
    title:
      'Realize timely implementation of duty-free and quota-free market access on a lasting basis for all least developed countries, consistent with World Trade Organization decisions, including by ensuring that preferential rules of origin applicable to imports from least developed countries are transparent and simple, and contribute to facilitating market access',
  },
  {
    goal: 17,
    target: '17.13',
    title:
      'Enhance global macroeconomic stability, including through policy coordination and policy coherence',
  },
  { goal: 17, target: '17.14', title: 'Enhance policy coherence for sustainable development' },
  {
    goal: 17,
    target: '17.15',
    title:
      'Respect each country’s policy space and leadership to establish and implement policies for poverty eradication and sustainable development',
  },
  {
    goal: 17,
    target: '17.16',
    title:
      'Enhance the Global Partnership for Sustainable Development, complemented by multi-stakeholder partnerships that mobilize and share knowledge, expertise, technology and financial resources, to support the achievement of the Sustainable Development Goals in all countries, in particular developing countries',
  },
  {
    goal: 17,
    target: '17.17',
    title:
      'Encourage and promote effective public, public-private and civil society partnerships, building on the experience and resourcing strategies of partnerships',
  },
  {
    goal: 17,
    target: '17.18',
    title:
      'By 2020, enhance capacity-building support to developing countries, including for least developed countries and small island developing States, to increase significantly the availability of high-quality, timely and reliable data disaggregated by income, gender, age, race, ethnicity, migratory status, disability, geographic location and other characteristics relevant in national contexts',
  },
  {
    goal: 17,
    target: '17.19',
    title:
      'By 2030, build on existing initiatives to develop measurements of progress on sustainable development that complement gross domestic product, and support statistical capacity-building in developing countries',
  },
];

export const INDICATORS: readonly IndicatorRow[] = [
  {
    goal: 1,
    target: '1.1',
    indicator: '1.1.1',
    title:
      'Proportion of the population living below the international poverty line by sex, age, employment status and geographic location (urban/rural)',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-01-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-01-01b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.2',
    indicator: '1.2.1',
    title: 'Proportion of population living below the national poverty line, by sex and age',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.2',
    indicator: '1.2.2',
    title:
      'Proportion of men, women and children of all ages living in poverty in all its dimensions according to national definitions',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-02-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.3',
    indicator: '1.3.1',
    title:
      'Proportion of population covered by social protection floors/systems, by sex, distinguishing children, unemployed persons, older persons, persons with disabilities, pregnant women, newborns, work-injury victims and the poor and the vulnerable',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-03-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-03-01b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.4',
    indicator: '1.4.1',
    title: 'Proportion of population living in households with access to basic services',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.4',
    indicator: '1.4.2',
    title:
      'Proportion of total adult population with secure tenure rights to land, (a) with legally recognized documentation, and (b) who perceive their rights to land as secure, by sex and type of tenure',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-04-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.5',
    indicator: '1.5.1',
    title:
      'Number of deaths, missing persons and directly affected persons attributed to disasters per 100,000 population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-05-01.pdf'],
    alsoListedAs: ['11.5.1', '13.1.1'],
  },
  {
    goal: 1,
    target: '1.5',
    indicator: '1.5.2',
    title:
      'Direct economic loss attributed to disasters in relation to global gross domestic product (GDP)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-05-02.pdf'],
    alsoListedAs: ['11.5.2'],
  },
  {
    goal: 1,
    target: '1.5',
    indicator: '1.5.3',
    title:
      'Number of countries that adopt and implement national disaster risk reduction strategies in line with the Sendai Framework for Disaster Risk Reduction 2015–2030',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-05-03.pdf'],
    alsoListedAs: ['11.b.1', '13.1.2'],
  },
  {
    goal: 1,
    target: '1.5',
    indicator: '1.5.4',
    title:
      'Proportion of local governments that adopt and implement local disaster risk reduction strategies in line with national disaster risk reduction strategies',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-05-04.pdf'],
    alsoListedAs: ['11.b.2', '13.1.3'],
  },
  {
    goal: 1,
    target: '1.a',
    indicator: '1.a.1',
    title:
      'Total official development assistance grants that focus on poverty reduction as a share of the recipient country’s gross national income',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-0a-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.a',
    indicator: '1.a.2',
    title:
      'Proportion of total government spending on essential services (education, health and social protection)',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-0a-02a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-01-0a-02b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 1,
    target: '1.b',
    indicator: '1.b.1',
    title: 'Pro-poor public social spending',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-0b-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.1',
    indicator: '2.1.1',
    title: 'Prevalence of undernourishment',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.1',
    indicator: '2.1.2',
    title:
      'Prevalence of moderate or severe food insecurity in the population, based on the Food Insecurity Experience Scale (FIES)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.2',
    indicator: '2.2.1',
    title:
      'Prevalence of stunting (height for age <-2 standard deviation from the median of the World Health Organization (WHO) Child Growth Standards) among children under 5 years of age',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.2',
    indicator: '2.2.2',
    title:
      'Prevalence of malnutrition (weight for height >+2 or <-2 standard deviation from the median of the WHO Child Growth Standards) among children under 5 years of age, by type (wasting and overweight)',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-02-02a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-02-02b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.2',
    indicator: '2.2.3',
    title: 'Prevalence of anaemia in women aged 15 to 49 years, by pregnancy status (percentage)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-02-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.2',
    indicator: '2.2.4',
    title:
      'Prevalence of minimum dietary diversity, by population group (children aged 6 to 23 months and non-pregnant women aged 15 to 49 years)',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-02-04a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-02-04b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.3',
    indicator: '2.3.1',
    title:
      'Volume of production per labour unit by classes of farming/pastoral/forestry enterprise size',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.3',
    indicator: '2.3.2',
    title: 'Average income of small-scale food producers, by sex and indigenous status',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.4',
    indicator: '2.4.1',
    title: 'Proportion of agricultural area under productive and sustainable agriculture',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-04-01.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-04-01proxy.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.5',
    indicator: '2.5.1',
    title:
      'Number of (a) plant and (b) animal genetic resources for food and agriculture secured in either medium- or long-term conservation facilities',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-05-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-02-05-01b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.5',
    indicator: '2.5.2',
    title: 'Proportion of local and transboundary breeds classified as being at risk of extinction',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-05-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.a',
    indicator: '2.a.1',
    title: 'The agriculture orientation index for government expenditures',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-0A-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.a',
    indicator: '2.a.2',
    title:
      'Total official flows (official development assistance plus other official flows) to the agriculture sector',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-0A-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.b',
    indicator: '2.b.1',
    title: 'Agricultural export subsidies',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-0B-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 2,
    target: '2.c',
    indicator: '2.c.1',
    title: 'Indicator of food price anomalies',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-0C-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.1',
    indicator: '3.1.1',
    title: 'Maternal mortality ratio',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.1',
    indicator: '3.1.2',
    title: 'Proportion of births attended by skilled health personnel',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.2',
    indicator: '3.2.1',
    title: 'Under-5 mortality rate',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.2',
    indicator: '3.2.2',
    title: 'Neonatal mortality rate',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-02-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.3',
    indicator: '3.3.1',
    title:
      'Number of new HIV infections per 1,000 uninfected population, by sex, age and key populations',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.3',
    indicator: '3.3.2',
    title: 'Tuberculosis incidence per 100,000 population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.3',
    indicator: '3.3.3',
    title: 'Malaria incidence per 1,000 population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-03-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.3',
    indicator: '3.3.4',
    title: 'Hepatitis B incidence per 100,000 population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-03-04.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.3',
    indicator: '3.3.5',
    title: 'Number of people requiring interventions against neglected tropical diseases',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-03-05.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.4',
    indicator: '3.4.1',
    title:
      'Mortality rate attributed to cardiovascular disease, cancer, diabetes or chronic respiratory disease',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.4',
    indicator: '3.4.2',
    title: 'Suicide mortality rate',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-04-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.5',
    indicator: '3.5.1',
    title:
      'Coverage of treatment interventions (pharmacological, psychosocial and rehabilitation and aftercare services) for substance use disorders',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.5',
    indicator: '3.5.2',
    title:
      'Alcohol per capita consumption (aged 15 years and older) within a calendar year in litres of pure alcohol',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-05-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.6',
    indicator: '3.6.1',
    title: 'Death rate due to road traffic injuries',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.7',
    indicator: '3.7.1',
    title:
      'Proportion of women of reproductive age (aged 15–49 years) who have their need for family planning satisfied with modern methods',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-07-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.7',
    indicator: '3.7.2',
    title:
      'Adolescent birth rate (aged 10–14 years; aged 15–19 years) per 1,000 women in that age group',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-07-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.8',
    indicator: '3.8.1',
    title: 'Coverage of essential health services',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-08-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.8',
    indicator: '3.8.2',
    title:
      'Proportion of population with positive out-of-pocket household expenditures on health exceeding 40 per cent of household discretionary budget',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-08-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.9',
    indicator: '3.9.1',
    title: 'Mortality rate attributed to household and ambient air pollution',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-09-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.9',
    indicator: '3.9.2',
    title:
      'Mortality rate attributed to unsafe water, unsafe sanitation and lack of hygiene (exposure to unsafe Water, Sanitation and Hygiene for All (WASH) services)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-09-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.9',
    indicator: '3.9.3',
    title: 'Mortality rate attributed to unintentional poisoning',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-09-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.a',
    indicator: '3.a.1',
    title:
      'Age-standardized prevalence of current tobacco use among persons aged 15 years and older',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-0a-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.b',
    indicator: '3.b.1',
    title:
      'Proportion of the target population covered by all vaccines included in their national programme',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-0b-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.b',
    indicator: '3.b.2',
    title: 'Total net official development assistance to medical research and basic health sectors',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-0B-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.b',
    indicator: '3.b.3',
    title: 'Health product access index',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-03-0b-03.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-03-0b-03_NEW.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.c',
    indicator: '3.c.1',
    title: 'Health worker density and distribution',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-0C-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.d',
    indicator: '3.d.1',
    title: 'International Health Regulations (IHR) capacity and health emergency preparedness',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-0D-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 3,
    target: '3.d',
    indicator: '3.d.2',
    title: 'Percentage of bloodstream infections due to selected antimicrobial-resistant organisms',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-03-0D-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.1',
    indicator: '4.1.1',
    title:
      'Proportion of children and young people (a) in grades 2/3; (b) at the end of primary; and (c) at the end of lower secondary achieving at least a minimum proficiency level in (i) reading and (ii) mathematics, by sex',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.1',
    indicator: '4.1.2',
    title:
      'Completion rate (primary education, lower secondary education, upper secondary education)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.2',
    indicator: '4.2.1',
    title:
      'Proportion of children aged 24–59 months who are developmentally on track in health, learning and psychosocial well-being, by sex',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.2',
    indicator: '4.2.2',
    title:
      'Participation rate in organized learning (one year before the official primary entry age), by sex',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-02-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.3',
    indicator: '4.3.1',
    title:
      'Participation rate of youth and adults in formal and non-formal education and training in the previous 12 months, by sex',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.4',
    indicator: '4.4.1',
    title:
      'Proportion of youth and adults with information and communications technology (ICT) skills, by type of skill',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.5',
    indicator: '4.5.1',
    title:
      'Parity indices (female/male, rural/urban, bottom/top wealth quintile and others such as disability status, indigenous peoples and conflict-affected, as data become available) for all education indicators on this list that can be disaggregated',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.6',
    indicator: '4.6.1',
    title: 'Youth/adult literacy rate',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.7',
    indicator: '4.7.1',
    title:
      'Extent to which (i) global citizenship education and (ii) education for sustainable development are mainstreamed in (a) national education policies; (b) curricula; (c) teacher education; and (d) student assessment',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-07-01.pdf'],
    alsoListedAs: ['12.8.1', '13.3.1'],
  },
  {
    goal: 4,
    target: '4.a',
    indicator: '4.a.1',
    title: 'Proportion of schools offering basic services, by type of service',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-0A-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.b',
    indicator: '4.b.1',
    title: 'Volume of official development assistance flows for scholarships',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-0B-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 4,
    target: '4.c',
    indicator: '4.c.1',
    title: 'Proportion of teachers with the minimum required qualifications, by education level',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-04-0C-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.1',
    indicator: '5.1.1',
    title:
      'Whether or not legal frameworks are in place to promote, enforce and monitor equality and non-discrimination on the basis of sex',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.2',
    indicator: '5.2.1',
    title:
      'Proportion of ever-partnered women and girls aged 15 years and older subjected to physical, sexual or psychological violence by a current or former intimate partner in the previous 12 months, by form of violence and by age',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.2',
    indicator: '5.2.2',
    title:
      'Proportion of women and girls aged 15 years and older subjected to sexual violence by persons other than an intimate partner in the previous 12 months, by age and place of occurrence',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-02-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.3',
    indicator: '5.3.1',
    title:
      'Proportion of women aged 20–24 years who were married or in a union before age 15 and before age 18',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.3',
    indicator: '5.3.2',
    title:
      'Proportion of girls and women aged 15–49 years who have undergone female genital mutilation, by age',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.4',
    indicator: '5.4.1',
    title: 'Proportion of time spent on unpaid domestic and care work, by sex, age and location',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.5',
    indicator: '5.5.1',
    title:
      'Proportion of seats held by women in (a) national parliaments and (b) local governments',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-05-05-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-05-05-01b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.5',
    indicator: '5.5.2',
    title: 'Proportion of women in managerial positions',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-05-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.6',
    indicator: '5.6.1',
    title:
      'Proportion of women aged 15–49 years who make their own informed decisions regarding sexual relations, contraceptive use and reproductive health care',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.6',
    indicator: '5.6.2',
    title:
      'Number of countries with laws and regulations that guarantee full and equal access to women and men aged 15 years and older to sexual and reproductive health care, information and education',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-06-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.a',
    indicator: '5.a.1',
    title:
      '(a) Proportion of total agricultural population with ownership or secure rights over agricultural land, by sex; and (b) share of women among owners or rights-bearers of agricultural land, by type of tenure',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-0a-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.a',
    indicator: '5.a.2',
    title:
      'Proportion of countries where the legal framework (including customary law) guarantees women’s equal rights to land ownership and/or control',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-0A-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.b',
    indicator: '5.b.1',
    title: 'Proportion of individuals who own a mobile telephone, by sex',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-0B-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 5,
    target: '5.c',
    indicator: '5.c.1',
    title:
      'Proportion of countries with systems to track and make public allocations for gender equality and women’s empowerment',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-05-0c-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.1',
    indicator: '6.1.1',
    title: 'Proportion of population using safely managed drinking water services',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.2',
    indicator: '6.2.1',
    title:
      'Proportion of population using (a) safely managed sanitation services and (b) a hand-washing facility with soap and water',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-06-02-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-06-02-01b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.3',
    indicator: '6.3.1',
    title: 'Proportion of domestic and industrial wastewater flows safely treated',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.3',
    indicator: '6.3.2',
    title: 'Proportion of bodies of water with good ambient water quality',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.4',
    indicator: '6.4.1',
    title: 'Change in water-use efficiency over time',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.4',
    indicator: '6.4.2',
    title:
      'Level of water stress: freshwater withdrawal as a proportion of available freshwater resources',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-04-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.5',
    indicator: '6.5.1',
    title: 'Degree of integrated water resources management',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.5',
    indicator: '6.5.2',
    title:
      'Proportion of transboundary basin area with an operational arrangement for water cooperation',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-05-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.6',
    indicator: '6.6.1',
    title: 'Change in the extent of water-related ecosystems over time',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-06-06-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-06-06-01b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.a',
    indicator: '6.a.1',
    title:
      'Amount of water- and sanitation-related official development assistance that is part of a government-coordinated spending plan',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-0A-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 6,
    target: '6.b',
    indicator: '6.b.1',
    title:
      'Proportion of local administrative units with established and operational policies and procedures for participation of local communities in water and sanitation management',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-06-0B-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 7,
    target: '7.1',
    indicator: '7.1.1',
    title: 'Proportion of population with access to electricity',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-07-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 7,
    target: '7.1',
    indicator: '7.1.2',
    title: 'Proportion of population with primary reliance on clean fuels and technology',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-07-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 7,
    target: '7.2',
    indicator: '7.2.1',
    title: 'Renewable energy share in the total final energy consumption',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-07-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 7,
    target: '7.3',
    indicator: '7.3.1',
    title: 'Energy intensity measured in terms of primary energy and GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-07-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 7,
    target: '7.a',
    indicator: '7.a.1',
    title:
      'International financial flows to developing countries in support of clean energy research and development and renewable energy production, including in hybrid systems',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-07-0a-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 7,
    target: '7.b',
    indicator: '7.b.1',
    title:
      'Installed renewable energy-generating capacity in developing and developed countries (in watts per capita)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-07-0b-01.pdf'],
    alsoListedAs: ['12.a.1'],
  },
  {
    goal: 8,
    target: '8.1',
    indicator: '8.1.1',
    title: 'Annual growth rate of real GDP per capita',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.2',
    indicator: '8.2.1',
    title: 'Annual growth rate of real GDP per employed person',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.3',
    indicator: '8.3.1',
    title: 'Proportion of informal employment in total employment, by sector and sex',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.4',
    indicator: '8.4.1',
    title: 'Material footprint, material footprint per capita, and material footprint per GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-04-01.pdf'],
    alsoListedAs: ['12.2.1'],
  },
  {
    goal: 8,
    target: '8.4',
    indicator: '8.4.2',
    title:
      'Domestic material consumption, domestic material consumption per capita, and domestic material consumption per GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-04-02.pdf'],
    alsoListedAs: ['12.2.2'],
  },
  {
    goal: 8,
    target: '8.5',
    indicator: '8.5.1',
    title:
      'Average hourly earnings of employees, by sex, age, occupation and persons with disabilities',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.5',
    indicator: '8.5.2',
    title: 'Unemployment rate, by sex, age and persons with disabilities',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-05-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.6',
    indicator: '8.6.1',
    title: 'Proportion of youth (aged 15–24 years) not in education, employment or training',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.7',
    indicator: '8.7.1',
    title:
      'Proportion and number of children aged 5–17 years engaged in child labour, by sex and age',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-07-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.8',
    indicator: '8.8.1',
    title:
      'Fatal and non-fatal occupational injuries per 100,000 workers, by sex and migrant status',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-08-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.8',
    indicator: '8.8.2',
    title:
      'Level of national compliance with labour rights (freedom of association and collective bargaining) based on International Labour Organization (ILO) textual sources and national legislation, by sex and migrant status',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-08-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.9',
    indicator: '8.9.1',
    title: 'Tourism direct GDP as a proportion of total GDP and in growth rate',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-09-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.9',
    indicator: '8.9.2',
    title: 'Employed persons in the tourism industries',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-09-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.10',
    indicator: '8.10.1',
    title:
      '(a) Number of commercial bank branches per 100,000 adults and (b) number of automated teller machines (ATMs) per 100,000 adults',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-10-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.10',
    indicator: '8.10.2',
    title:
      'Proportion of adults (15 years and older) with an account at a bank or other financial institution or with a mobile-money-service provider',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-10-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.a',
    indicator: '8.a.1',
    title: 'Aid for Trade commitments and disbursements',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-0A-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 8,
    target: '8.b',
    indicator: '8.b.1',
    title:
      'Existence of a developed and operationalized national strategy for youth employment, as a distinct strategy or as part of a national employment strategy',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-08-0b-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.1',
    indicator: '9.1.1',
    title: 'Proportion of the rural population who live within 2 km of an all-season road',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.1',
    indicator: '9.1.2',
    title: 'Passenger and freight volumes, by mode of transport',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.2',
    indicator: '9.2.1',
    title: 'Manufacturing value added as a proportion of GDP and per capita',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.2',
    indicator: '9.2.2',
    title: 'Manufacturing employment as a proportion of total employment',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-02-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.3',
    indicator: '9.3.1',
    title:
      'Proportion of small-scale industries in total industry value added, based on (a) international classification and (b) national classifications',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.3',
    indicator: '9.3.2',
    title: 'Proportion of small-scale industries with a loan or line of credit',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.4',
    indicator: '9.4.1',
    title: 'CO2 emission per unit of value added',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.5',
    indicator: '9.5.1',
    title: 'Research and development expenditure as a proportion of GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.5',
    indicator: '9.5.2',
    title: 'Researchers (in full-time equivalent) per million inhabitants',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-05-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.a',
    indicator: '9.a.1',
    title:
      'Total official international support (official development assistance plus other official flows) to infrastructure',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-0A-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.b',
    indicator: '9.b.1',
    title: 'Proportion of medium and high-tech industry value added in total value added',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-0B-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 9,
    target: '9.c',
    indicator: '9.c.1',
    title: 'Proportion of population covered by a mobile network, by technology',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-09-0C-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.1',
    indicator: '10.1.1',
    title:
      'Growth rates of household expenditure or income per capita among the bottom 40 per cent of the population and the total population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.2',
    indicator: '10.2.1',
    title:
      'Proportion of people living below 50 per cent of median income, by sex, age and persons with disabilities',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.3',
    indicator: '10.3.1',
    title:
      'Proportion of population reporting having personally felt discriminated against or harassed in the previous 12 months on the basis of a ground of discrimination prohibited under international human rights law',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-03-01.pdf'],
    alsoListedAs: ['16.b.1'],
  },
  {
    goal: 10,
    target: '10.4',
    indicator: '10.4.1',
    title: 'Labour share of GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.4',
    indicator: '10.4.2',
    title: 'Redistributive impact of fiscal policy on the Gini index',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-04-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.5',
    indicator: '10.5.1',
    title: 'Financial Soundness Indicators',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.6',
    indicator: '10.6.1',
    title:
      'Proportion of members and voting rights of developing countries in international organizations',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-06-01.pdf'],
    alsoListedAs: ['16.8.1'],
  },
  {
    goal: 10,
    target: '10.7',
    indicator: '10.7.1',
    title:
      'Recruitment cost borne by employee as a proportion of monthly income earned in country of destination',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-07-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.7',
    indicator: '10.7.2',
    title:
      'Proportion of countries with migration policies that facilitate orderly, safe, regular and responsible migration and mobility of people',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-07-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.7',
    indicator: '10.7.3',
    title:
      'Number of people who died or disappeared in the process of migration towards an international destination',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-07-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.7',
    indicator: '10.7.4',
    title: 'Proportion of the population who are refugees, by country of origin',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-07-04.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.a',
    indicator: '10.a.1',
    title:
      'Proportion of tariff lines applied to imports from least developed countries and developing countries with zero-tariff',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-0A-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.b',
    indicator: '10.b.1',
    title:
      'Total resource flows for development (e.g. official development assistance, foreign direct investment and other flows)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-0B-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 10,
    target: '10.c',
    indicator: '10.c.1',
    title: 'Remittance costs as a proportion of the amount remitted',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-10-0C-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.1',
    indicator: '11.1.1',
    title:
      'Proportion of urban population living in slums, informal settlements or inadequate housing',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.2',
    indicator: '11.2.1',
    title:
      'Proportion of population that has convenient access to public transport, by sex, age and persons with disabilities',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.3',
    indicator: '11.3.1',
    title: 'Ratio of land consumption rate to population growth rate',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.3',
    indicator: '11.3.2',
    title:
      'Proportion of cities with a direct participation structure of civil society in urban planning and management that operate regularly and democratically',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.4',
    indicator: '11.4.1',
    title:
      'Total per capita expenditure on the preservation, protection and conservation of all cultural and natural heritage, by source of funding (public, private), type of heritage (cultural, natural) and level of government (national, regional, and local/municipal)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.5',
    indicator: '11.5.1',
    title:
      'Number of deaths, missing persons and directly affected persons attributed to disasters per 100,000 population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-05-01.pdf'],
    alsoListedAs: ['1.5.1', '13.1.1'],
  },
  {
    goal: 11,
    target: '11.5',
    indicator: '11.5.2',
    title:
      'Direct economic loss attributed to disasters in relation to global gross domestic product (GDP)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-05-02.pdf'],
    alsoListedAs: ['1.5.2'],
  },
  {
    goal: 11,
    target: '11.5',
    indicator: '11.5.3',
    title:
      '(a) Damage to critical infrastructure and (b) number of disruptions to basic services, attributed to disasters',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-05-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.6',
    indicator: '11.6.1',
    title:
      'Proportion of municipal solid waste collected and managed in controlled facilities out of total municipal waste generated, by cities',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.6',
    indicator: '11.6.2',
    title:
      'Annual mean levels of fine particulate matter (e.g. PM2.5 and PM10) in cities (population weighted)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-06-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.7',
    indicator: '11.7.1',
    title:
      'Average share of the built-up area of cities that is open space for public use for all, by sex, age and persons with disabilities',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-07-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.7',
    indicator: '11.7.2',
    title:
      'Proportion of persons victim of non-sexual or sexual harassment, by sex, age, disability status and place of occurrence, in the previous 12 months',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-07-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.a',
    indicator: '11.a.1',
    title:
      'Number of countries that have national urban policies or regional development plans that (a) respond to population dynamics; (b) ensure balanced territorial development; and (c) increase local fiscal space',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-0a-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 11,
    target: '11.b',
    indicator: '11.b.1',
    title:
      'Number of countries that adopt and implement national disaster risk reduction strategies in line with the Sendai Framework for Disaster Risk Reduction 2015–2030',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-0b-01.pdf'],
    alsoListedAs: ['1.5.3', '13.1.2'],
  },
  {
    goal: 11,
    target: '11.b',
    indicator: '11.b.2',
    title:
      'Proportion of local governments that adopt and implement local disaster risk reduction strategies in line with national disaster risk reduction strategies',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-0b-02.pdf'],
    alsoListedAs: ['1.5.4', '13.1.3'],
  },
  {
    goal: 11,
    target: '11.c',
    indicator: '11.c.1',
    title:
      'Total official development assistance and other official flows in support of urban infrastructure or urban infrastructure projects, by sector',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-11-0c-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.1',
    indicator: '12.1.1',
    title:
      'Number of countries developing, adopting or implementing policy instruments aimed at supporting the shift to sustainable consumption and production',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.2',
    indicator: '12.2.1',
    title: 'Material footprint, material footprint per capita, and material footprint per GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-02-01.pdf'],
    alsoListedAs: ['8.4.1'],
  },
  {
    goal: 12,
    target: '12.2',
    indicator: '12.2.2',
    title:
      'Domestic material consumption, domestic material consumption per capita, and domestic material consumption per GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-02-02.pdf'],
    alsoListedAs: ['8.4.2'],
  },
  {
    goal: 12,
    target: '12.3',
    indicator: '12.3.1',
    title: '(a) Food loss index and (b) food waste index',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-12-03-01A.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-12-03-01B.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.4',
    indicator: '12.4.1',
    title:
      'Number of parties to international multilateral environmental agreements on hazardous waste, and other chemicals that meet their commitments and obligations in transmitting information as required by each relevant agreement',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.4',
    indicator: '12.4.2',
    title:
      '(a) Hazardous waste generated per capita; and (b) proportion of hazardous waste treated, by type of treatment',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-04-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.5',
    indicator: '12.5.1',
    title: 'National recycling rate, tons of material recycled',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.6',
    indicator: '12.6.1',
    title: 'Number of companies publishing sustainability reports',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.7',
    indicator: '12.7.1',
    title:
      'Number of countries implementing sustainable public procurement policies and action plans',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-07-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.8',
    indicator: '12.8.1',
    title:
      'Extent to which (i) global citizenship education and (ii) education for sustainable development are mainstreamed in (a) national education policies; (b) curricula; (c) teacher education; and (d) student assessment',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-08-01.pdf'],
    alsoListedAs: ['4.7.1', '13.3.1'],
  },
  {
    goal: 12,
    target: '12.a',
    indicator: '12.a.1',
    title:
      'Installed renewable energy-generating capacity in developing and developed countries (in watts per capita)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-0a-01.pdf'],
    alsoListedAs: ['7.b.1'],
  },
  {
    goal: 12,
    target: '12.b',
    indicator: '12.b.1',
    title:
      'Implementation of standard accounting tools to monitor the economic and environmental aspects of tourism sustainability',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-0b-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 12,
    target: '12.c',
    indicator: '12.c.1',
    title: 'Amount of fossil-fuel subsidies (production and consumption) per unit of GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-0c-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 13,
    target: '13.1',
    indicator: '13.1.1',
    title:
      'Number of deaths, missing persons and directly affected persons attributed to disasters per 100,000 population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-01-01.pdf'],
    alsoListedAs: ['1.5.1', '11.5.1'],
  },
  {
    goal: 13,
    target: '13.1',
    indicator: '13.1.2',
    title:
      'Number of countries that adopt and implement national disaster risk reduction strategies in line with the Sendai Framework for Disaster Risk Reduction 2015–2030',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-01-02.pdf'],
    alsoListedAs: ['1.5.3', '11.b.1'],
  },
  {
    goal: 13,
    target: '13.1',
    indicator: '13.1.3',
    title:
      'Proportion of local governments that adopt and implement local disaster risk reduction strategies in line with national disaster risk reduction strategies',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-01-03.pdf'],
    alsoListedAs: ['1.5.4', '11.b.2'],
  },
  {
    goal: 13,
    target: '13.2',
    indicator: '13.2.1',
    title:
      'Number of countries with reports under the Paris Agreement, as submitted to the secretariat of the United Nations Framework Convention on Climate Change',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-02-01.pdf'],
    alsoListedAs: ['13.b.1'],
  },
  {
    goal: 13,
    target: '13.2',
    indicator: '13.2.2',
    title: 'Total greenhouse gas emissions per year',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-02-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 13,
    target: '13.3',
    indicator: '13.3.1',
    title:
      'Extent to which (i) global citizenship education and (ii) education for sustainable development are mainstreamed in (a) national education policies; (b) curricula; (c) teacher education; and (d) student assessment',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-03-01.pdf'],
    alsoListedAs: ['4.7.1', '12.8.1'],
  },
  {
    goal: 13,
    target: '13.a',
    indicator: '13.a.1',
    title:
      'Amounts provided and mobilized in United States dollars per year in relation to the continued existing collective mobilization goal of the $100 billion commitment through to 2025',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-0a-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 13,
    target: '13.b',
    indicator: '13.b.1',
    title:
      'Number of least developed countries and small island developing States with nationally determined contributions, long-term strategies, national adaptation plans and adaptation communications, as reported to the secretariat of the United Nations Framework Convention on Climate Change',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-13-0b-01.pdf'],
    alsoListedAs: ['13.2.1'],
  },
  {
    goal: 14,
    target: '14.1',
    indicator: '14.1.1',
    title: '(a) Index of coastal eutrophication; and (b) plastic debris density',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.2',
    indicator: '14.2.1',
    title: 'Number of countries using ecosystem-based approaches to managing marine areas',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.3',
    indicator: '14.3.1',
    title:
      'Average marine acidity (pH) measured at agreed suite of representative sampling stations',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.4',
    indicator: '14.4.1',
    title: 'Proportion of fish stocks within biologically sustainable levels',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.5',
    indicator: '14.5.1',
    title: 'Coverage of protected areas in relation to marine areas',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.6',
    indicator: '14.6.1',
    title:
      'Degree of implementation of international instruments aiming to combat illegal, unreported and unregulated fishing',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.7',
    indicator: '14.7.1',
    title:
      'Sustainable fisheries as a proportion of GDP in small island developing States, least developed countries and all countries',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-07-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.a',
    indicator: '14.a.1',
    title:
      'Proportion of total research budget allocated to research in the field of marine technology',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-0a-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.b',
    indicator: '14.b.1',
    title:
      'Degree of application of a legal/regulatory/ policy/institutional framework which recognizes and protects access rights for small-scale fisheries',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-0b-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 14,
    target: '14.c',
    indicator: '14.c.1',
    title:
      'Number of countries making progress in ratifying, accepting and implementing through legal, policy and institutional frameworks, ocean-related instruments that implement international law, as reflected in the United Nations Convention on the Law of the Sea, for the conservation and sustainable use of the oceans and their resources',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-14-0c-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.1',
    indicator: '15.1.1',
    title: 'Forest area as a proportion of total land area',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.1',
    indicator: '15.1.2',
    title:
      'Proportion of important sites for terrestrial and freshwater biodiversity that are covered by protected areas, by ecosystem type',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.2',
    indicator: '15.2.1',
    title: 'Progress towards sustainable forest management',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.3',
    indicator: '15.3.1',
    title: 'Proportion of land that is degraded over total land area',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.4',
    indicator: '15.4.1',
    title: 'Coverage by protected areas of important sites for mountain biodiversity',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.4',
    indicator: '15.4.2',
    title: '(a) Mountain Green Cover Index and (b) proportion of degraded mountain land',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-04-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.5',
    indicator: '15.5.1',
    title: 'Red List Index',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.6',
    indicator: '15.6.1',
    title:
      'Number of countries that have adopted legislative, administrative and policy frameworks to ensure fair and equitable sharing of benefits',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.7',
    indicator: '15.7.1',
    title: 'Proportion of traded wildlife that was poached or illicitly trafficked',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-07-01.pdf'],
    alsoListedAs: ['15.c.1'],
  },
  {
    goal: 15,
    target: '15.8',
    indicator: '15.8.1',
    title:
      'Proportion of countries adopting relevant national legislation and adequately resourcing the prevention or control of invasive alien species',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-08-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.9',
    indicator: '15.9.1',
    title:
      '(a) Number of countries that have established national targets in accordance with or similar to Kunming-Montreal Global Biodiversity Framework Target 14 in their national biodiversity strategy and action plans and the progress reported towards these targets; and (b) integration of biodiversity into national accounting and reporting systems, defined as implementation of the System of Environmental-Economic Accounting',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-09-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 15,
    target: '15.a',
    indicator: '15.a.1',
    title:
      '(a) Official development assistance on conservation and sustainable use of biodiversity; and (b) revenue generated and finance mobilized from biodiversity-relevant economic instruments',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-0a-01.pdf'],
    alsoListedAs: ['15.b.1'],
  },
  {
    goal: 15,
    target: '15.b',
    indicator: '15.b.1',
    title:
      '(a) Official development assistance on conservation and sustainable use of biodiversity; and (b) revenue generated and finance mobilized from biodiversity-relevant economic instruments',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-0b-01.pdf'],
    alsoListedAs: ['15.a.1'],
  },
  {
    goal: 15,
    target: '15.c',
    indicator: '15.c.1',
    title: 'Proportion of traded wildlife that was poached or illicitly trafficked',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-15-0c-01.pdf'],
    alsoListedAs: ['15.7.1'],
  },
  {
    goal: 16,
    target: '16.1',
    indicator: '16.1.1',
    title: 'Number of victims of intentional homicide per 100,000 population, by sex and age',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.1',
    indicator: '16.1.2',
    title: 'Conflict-related deaths per 100,000 population, by sex, age and cause',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.1',
    indicator: '16.1.3',
    title:
      'Proportion of population subjected to (a) physical violence, (b) psychological violence and/or (c) sexual violence in the previous 12 months',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-01-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.1',
    indicator: '16.1.4',
    title:
      'Proportion of population that feel safe walking alone around the area they live after dark',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-01-04.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.2',
    indicator: '16.2.1',
    title:
      'Proportion of children aged 1–17 years who experienced any physical punishment and/or psychological aggression by caregivers in the past month',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.2',
    indicator: '16.2.2',
    title:
      'Number of victims of human trafficking per 100,000 population, by sex, age and form of exploitation',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-02-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.2',
    indicator: '16.2.3',
    title:
      'Proportion of young women and men aged 18–29 years who experienced sexual violence by age 18',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-02-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.3',
    indicator: '16.3.1',
    title:
      'Proportion of victims of (a) physical, (b) psychological and/or (c) sexual violence in the previous 12 months who reported their victimization to competent authorities or other officially recognized conflict resolution mechanisms',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.3',
    indicator: '16.3.2',
    title: 'Unsentenced detainees as a proportion of overall prison population',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.3',
    indicator: '16.3.3',
    title:
      'Proportion of the population who have experienced a dispute in the past two years and who accessed a formal or informal dispute resolution mechanism, by type of mechanism',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-03-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.4',
    indicator: '16.4.1',
    title:
      'Total value of inward and outward illicit financial flows (in current United States dollars)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.4',
    indicator: '16.4.2',
    title:
      'Proportion of seized, found or surrendered arms whose illicit origin or context has been traced or established by a competent authority in line with international instruments',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-04-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.5',
    indicator: '16.5.1',
    title:
      'Proportion of persons who had at least one contact with a public official and who paid a bribe to a public official, or were asked for a bribe by those public officials, during the previous 12 months',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.5',
    indicator: '16.5.2',
    title:
      'Proportion of businesses that had at least one contact with a public official and that paid a bribe to a public official, or were asked for a bribe by those public officials during the previous 12 months',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-05-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.6',
    indicator: '16.6.1',
    title:
      'Primary government expenditures as a proportion of original approved budget, by sector (or by budget codes or similar)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.6',
    indicator: '16.6.2',
    title: 'Proportion of population satisfied with their last experience of public services',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-06-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.7',
    indicator: '16.7.1',
    title:
      'Proportions of positions in national and local institutions, including (a) the legislatures; (b) the public service; and (c) the judiciary, compared to national distributions, by sex, age, persons with disabilities and population groups',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-16-07-01A.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-16-07-01b.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-16-07-01c.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.7',
    indicator: '16.7.2',
    title:
      'Proportion of population who believe decision-making is inclusive and responsive, by sex, age, disability and population group',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-07-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.8',
    indicator: '16.8.1',
    title:
      'Proportion of members and voting rights of developing countries in international organizations',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-08-01.pdf'],
    alsoListedAs: ['10.6.1'],
  },
  {
    goal: 16,
    target: '16.9',
    indicator: '16.9.1',
    title:
      'Proportion of children under 5 years of age whose births have been registered with a civil authority, by age',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-09-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.10',
    indicator: '16.10.1',
    title:
      'Number of verified cases of killing, kidnapping, enforced disappearance, arbitrary detention and torture of journalists, associated media personnel, trade unionists and human rights advocates in the previous 12 months',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-10-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.10',
    indicator: '16.10.2',
    title:
      'Number of countries that adopt and implement constitutional, statutory and/or policy guarantees for public access to information',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-10-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.a',
    indicator: '16.a.1',
    title:
      'Existence of independent national human rights institutions in compliance with the Paris Principles',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-0A-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 16,
    target: '16.b',
    indicator: '16.b.1',
    title:
      'Proportion of population reporting having personally felt discriminated against or harassed in the previous 12 months on the basis of a ground of discrimination prohibited under international human rights law',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-16-0b-01.pdf'],
    alsoListedAs: ['10.3.1'],
  },
  {
    goal: 17,
    target: '17.1',
    indicator: '17.1.1',
    title: 'Total government revenue as a proportion of GDP, by source',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-01-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.1',
    indicator: '17.1.2',
    title: 'Proportion of domestic budget funded by domestic taxes',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-01-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.2',
    indicator: '17.2.1',
    title:
      'Net official development assistance, total and to least developed countries, as a proportion of the Organization for Economic Cooperation and Development (OECD) Development Assistance Committee donors’ gross national income (GNI)',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-02-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.3',
    indicator: '17.3.1',
    title:
      'Additional financial resources mobilized for developing countries from multiple sources',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-03-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.3',
    indicator: '17.3.2',
    title: 'Volume of remittances (in United States dollars) as a proportion of total GDP',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-03-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.4',
    indicator: '17.4.1',
    title: 'Debt service as a proportion of exports of goods, services and primary income',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-04-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.5',
    indicator: '17.5.1',
    title:
      'Number of countries that adopt and implement investment promotion regimes for developing countries, including the least developed countries',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-05-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.6',
    indicator: '17.6.1',
    title: 'Fixed broadband subscriptions per 100 inhabitants, by speed',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-06-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.7',
    indicator: '17.7.1',
    title:
      'Total amount of funding for developing and developed countries to promote the development, transfer, dissemination and diffusion of environmentally sound technologies',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-07-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.8',
    indicator: '17.8.1',
    title: 'Proportion of individuals using the Internet',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-08-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.9',
    indicator: '17.9.1',
    title: 'Dollar value of official development assistance committed to developing countries',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-09-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.10',
    indicator: '17.10.1',
    title: 'Worldwide weighted tariff-average',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-10-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.11',
    indicator: '17.11.1',
    title: 'Developing countries’ and least developed countries’ share of global exports',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-11-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.12',
    indicator: '17.12.1',
    title:
      'Weighted average tariffs faced by developing countries, least developed countries and small island developing States',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-12-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.13',
    indicator: '17.13.1',
    title: 'Macroeconomic Dashboard',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-13-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.14',
    indicator: '17.14.1',
    title:
      'Number of countries with mechanisms in place to enhance policy coherence of sustainable development',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-14-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.15',
    indicator: '17.15.1',
    title:
      'Extent of use of country-owned results frameworks and planning tools by providers of development cooperation',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-15-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.16',
    indicator: '17.16.1',
    title:
      'Number of countries reporting progress in multi-stakeholder development effectiveness monitoring frameworks that support the achievement of the sustainable development goals',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-16-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.17',
    indicator: '17.17.1',
    title:
      'Amount in United States dollars committed to public-private partnerships for infrastructure',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-17-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.18',
    indicator: '17.18.1',
    title: 'Statistical capacity indicators',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-17-18-01a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-17-18-01b.pdf',
    ],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.18',
    indicator: '17.18.2',
    title:
      'Number of countries that have national statistical legislation that complies with the Fundamental Principles of Official Statistics',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-18-02.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.18',
    indicator: '17.18.3',
    title:
      'Number of countries with a national statistical plan that is fully funded and under implementation, by source of funding',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-18-03.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.19',
    indicator: '17.19.1',
    title:
      'Dollar value of all resources made available to strengthen statistical capacity in developing countries',
    metadataUrls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-17-19-01.pdf'],
    alsoListedAs: [],
  },
  {
    goal: 17,
    target: '17.19',
    indicator: '17.19.2',
    title:
      'Proportion of countries that (a) have conducted at least one population and housing census in the last 10 years; and (b) have achieved 100 per cent birth registration and 80 per cent death registration',
    metadataUrls: [
      'https://unstats.un.org/sdgs/metadata/files/Metadata-17-19-02a.pdf',
      'https://unstats.un.org/sdgs/metadata/files/Metadata-17-19-02b.pdf',
    ],
    alsoListedAs: [],
  },
];
