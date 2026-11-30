"use strict";

const dailyIdeas = [
  {
    wisdom: "Notice the difference between a reason you can test and a reason you merely find reassuring.",
    book: ["Discourse on Method", "René Descartes · 1637", "https://plato.stanford.edu/entries/descartes/",
      "Descartes sets out to rebuild his beliefs from propositions he considers secure. His method recommends dividing large problems into smaller ones, moving from the simplest steps toward the harder ones, and reviewing the chain for gaps. This is as much a guide to the practice of inquiry as a catalogue of conclusions.",
      "He tests the approach by doubting ordinary perception and inherited teachings. The act of doubting itself gives him a starting point: thinking requires a thinker. The lasting problem is how far the certainty of that starting point can carry us toward knowledge about an external world."],
    philosophy: ["When doubt earns its place", "Rationalism and the history of method", "https://plato.stanford.edu/entries/descartes-epistemology/",
      "The rise of mathematical physics invited a change in what European thinkers counted as an explanation. Descartes wanted natural inquiry to gain the clarity he saw in geometry. Systematic doubt was an instrument for that project, allowing him to ask which beliefs rested on custom and which survived scrutiny.",
      "In ordinary inquiry, it often makes more sense to ask what would make a particular claim doubtful than to suspend every belief. A useful test is to specify the evidence that would change your view. If none comes to mind, you may be protecting a commitment rather than examining it."],
  },
  {
    wisdom: "A habit can explain why you believe something. Evidence must explain why someone else should.",
    book: ["An Enquiry Concerning Human Understanding", "David Hume · 1748", "https://plato.stanford.edu/entries/hume/",
      "Hume distinguishes truths whose denial contains a contradiction from claims about how the world behaves. For the second kind, observation is indispensable. Yet experience supplies particular instances, while our practical decisions require expectations about events we have never seen.",
      "Hume argues that the move from experience to expectation rests on custom. We become prepared for one event after repeatedly seeing it follow another. The point is a challenge to anyone who thinks past regularity logically guarantees the future."],
    philosophy: ["The problem of induction", "Empiricism and causal inference", "https://plato.stanford.edu/entries/induction-problem/",
      "If a meteorologist uses past observations to predict tomorrow's weather, the method depends on patterns continuing under similar conditions. How can that assumption be justified without using another argument that relies on the past? Hume's eighteenth-century account makes this circularity hard to ignore.",
      "Modern accounts offer different kinds of justification. Probability theory helps compare expectations given assumptions, while experimental design helps determine which patterns track a cause. Both make the assumptions easier to see. They also explain why a successful prediction in one setting earns only provisional confidence elsewhere."],
  },
  {
    wisdom: "When a disagreement feels settled, try stating the other side’s strongest reason in words they would accept.",
    book: ["On Liberty", "John Stuart Mill · 1859", "https://plato.stanford.edu/entries/mill/",
      "Mill asks when society is justified in limiting an individual's freedom. Harm to others is the central ground for coercion in his argument. Offense and disapproval alone supply a weak case, because groups can use their influence to erase unconventional ways of thinking and living.",
      "His defense of open discussion also concerns people whose beliefs are true. A belief held without hearing a serious objection can harden into a slogan. Testing it in public keeps its reasons and its limits in view."],
    philosophy: ["Freedom under social pressure", "Liberalism and the tyranny of opinion", "https://plato.stanford.edu/entries/liberalism/",
      "Nineteenth-century arguments for representative government raised a further problem. A majority with electoral power can impose costs on dissenters through social pressure as well as legislation. Mill treats this as a political problem because conformity can narrow the experiments people are willing to try.",
      "The hard case is deciding which pressures amount to harm. Criticism can make an individual uncomfortable and still be a legitimate part of discussion. Threats and harassment can make participation practically impossible. Contemporary arguments over speech often turn on where a particular case stands between those examples."],
  },
  {
    wisdom: "Before judging someone’s choices, ask what options their circumstances made genuinely available.",
    book: ["A Vindication of the Rights of Woman", "Mary Wollstonecraft · 1792", "https://plato.stanford.edu/entries/wollstonecraft/",
      "Wollstonecraft argues that educational inequality makes it difficult to infer anything about natural ability from the differences a society observes. If girls are trained to seek approval and denied other paths to independence, their later conduct tells us a great deal about those incentives.",
      "Her proposed remedy is to cultivate reason, judgment, and the ability to earn a living. She connects public rights with everyday institutions, especially the family and the school. The argument asks readers to distinguish the capacities people have from the capacities they are allowed to develop."],
    philosophy: ["How institutions manufacture evidence", "Enlightenment arguments about education", "https://plato.stanford.edu/entries/feminism-political/",
      "Arguments about who should have political standing often rely on claims about who seems equipped to exercise it. Wollstonecraft turns that observation around. An institution that restricts opportunities can then point to the results of its own restrictions as a reason to keep them.",
      "One way to test an institutional explanation is to ask what would happen under different rules. This turns a debate about character into a debate about counterfactuals. The philosophical lesson applies anywhere that outcomes are used to justify the arrangements that helped produce them."],
  },
  {
    wisdom: "Put your best effort into the next choice you can make. Let outcomes tell you what to learn.",
    book: ["Meditations", "Marcus Aurelius · Second century", "https://plato.stanford.edu/entries/marcus-aurelius/",
      "These notes record a Roman emperor repeatedly reminding himself how to act under frustration, praise, fatigue, and the prospect of loss. He draws on Stoic ideas about judgment and character, treating his own anger and anxiety as occasions for examination.",
      "The recurring exercise is to separate the event from the interpretation that makes it painful or tempting. This discipline is paired with obligations to other people. Acting well includes how someone carries out a task, treats a colleague, and accepts correction."],
    philosophy: ["What the Stoics put in our hands", "Ancient ethics as practice", "https://plato.stanford.edu/entries/stoicism/",
      "Stoic teachers in the Hellenistic and Roman worlds distinguished choices and judgments from events beyond an individual's command. This is a distinction about the target of ethical effort. It helps explain how a person could be responsible for acting well even when circumstances made success unlikely.",
      "It is easy to confuse acceptance of uncertainty with giving up. The doctrine allows vigorous action and treats clear judgment as part of it. A useful version asks two questions: what deserves your effort, and which outcome are you demanding even though your effort cannot guarantee it?"],
  },
  {
    wisdom: "When a measurement leaves something out, learn what it leaves out before you decide what it means.",
    book: ["The Souls of Black Folk", "W. E. B. Du Bois · 1903", "https://plato.stanford.edu/entries/dubois/",
      "Du Bois combines history, memoir, social observation, and music to examine the United States after emancipation. Formal legal change had left institutions that shaped whose labor, education, and political participation counted. He brings those institutions into focus by writing about the lives they affected.",
      "His idea of double consciousness concerns the strain of understanding oneself through a society that views one with prejudice. The book invites a deeper question about knowledge: who can describe a social system accurately, and what does any single perspective fail to see?"],
    philosophy: ["Who gets to know a society?", "Du Bois and the philosophy of social inquiry", "https://plato.stanford.edu/entries/dubois/",
      "Du Bois worked across empirical sociology and moral criticism. Measuring differences in housing or employment can establish a pattern. Explaining the pattern then requires history, institutional knowledge, and testimony about how decisions are actually made.",
      "That distinction matters in contemporary social science. An easy-to-count outcome can conceal whose records survived, whose experience is recorded, or how a category was defined. Good inquiry makes those choices visible and treats people whose lives are studied as sources of knowledge."],
  },
  {
    wisdom: "A failed prediction is useful when you can say what the failure taught you.",
    book: ["The Structure of Scientific Revolutions", "Thomas Kuhn · 1962", "https://plato.stanford.edu/entries/thomas-kuhn/",
      "Kuhn describes ordinary scientific work as puzzle solving within an inherited framework. Researchers learn shared examples of good explanations and reliable methods. That training lets them make cumulative progress without reopening basic questions at the start of every experiment.",
      "Some stubborn anomalies eventually lead researchers to adopt a new framework with different problems, techniques, and examples. One of the book's central challenges is to understand continuity and rational comparison when a change alters the standards scientists use to judge success."],
    philosophy: ["When a scientific problem changes shape", "The history and philosophy of science", "https://plato.stanford.edu/entries/scientific-revolutions/",
      "An anomaly becomes important in relation to an explanation that is already doing useful work. A single unexpected observation can arise from a faulty instrument, a bad assumption, or a genuine failure of a theory. Scientific communities have to decide where to spend limited time investigating it.",
      "Kuhn drew attention to the way exemplary solutions teach scientists what to look for. That observation remains relevant to the use of benchmarks. If a field rewards a narrow kind of success, researchers can become excellent at tackling benchmark problems while losing sight of the larger question that motivated them."],
  },
];

const fossilFeatures = [
  ["The Archaeopteryx slab that preserves feathers", "Museum specimen from the Late Jurassic", "https://commons.wikimedia.org/wiki/Category:Berlin_Archaeopteryx",
    "The Berlin Archaeopteryx preserves both bones and traces of feathers. Its wings coexist with traits such as teeth, clawed fingers, and a long bony tail. This combination made it a particularly revealing specimen for people trying to understand the evolutionary origins of birds.",
    "A fossil with feathers establishes that those structures were present. The details of flight behavior require a separate argument from feather shape, joint mobility, muscle attachments, and comparison with living animals. Those distinctions are what make a specimen valuable long after its discovery."],
  ["What dinosaur footprints can tell us", "Fossil tracks and animal behavior", "https://www.nps.gov/subjects/fossils/trace-fossils.htm",
    "A track is evidence of an animal's activity at a particular time and place. Its size and repeated spacing can help researchers reconstruct how the animal moved. Several trackways through one surface can establish that different animals used the same environment, provided their time of formation is understood.",
    "Tracks also record properties of the ground. Mud depth, moisture, and the way a surface was covered can change the outline as much as the shape of the foot does. Researchers therefore examine the enclosing layers as carefully as the track itself."],
  ["Why fossil teeth survive so often", "The material science of the fossil record", "https://humanorigins.si.edu/evidence/human-fossils",
    "Teeth can survive processes that destroy many other parts of a skeleton. Their hard mineralized tissues resist wear and can preserve fine details. In a fossil sample, tooth shape and wear give paleontologists clues about which foods an animal could process and which it actually ate.",
    "That durability affects what scientists see in the record. A site rich in teeth does not necessarily represent an ecosystem full of the animals with the best-preserved teeth. A reconstruction has to account for how the sample formed before it can say what lived there."],
  ["Why soft-bodied Cambrian animals survived at Burgess Shale", "Exceptional preservation and evolution", "https://burgess-shale.rom.on.ca/",
    "Most fossils favor hard parts such as shells and bones. Burgess Shale specimens preserve outlines and structures of many ancient animals with soft bodies. This changes which organisms scientists can study, giving a much broader picture of the Cambrian sea floor.",
    "Exceptional fossil sites preserve selective snapshots. Local chemistry and burial conditions determine how much detail survives. Comparing multiple deposits helps scientists separate features of the ancient ecosystem from peculiarities of one place and its preservation."],
];

const knowledgeFeatures = [
  ["A map projection always makes choices", "General knowledge", "https://www.usgs.gov/educational-resources/map-projections",
    "A globe can preserve the relative shapes and areas of regions. A flat map cannot do so everywhere. Mapmakers choose a projection to suit a task, such as comparing the size of countries or keeping particular angles useful for navigation.",
    "When reading a map, look for the property it preserves. A map that is good for one task can give a misleading impression in another. The same principle applies to charts: the representation affects what stands out and what takes work to compare."],
  ["How a calendar keeps track of seasons", "General knowledge", "https://aa.usno.navy.mil/faq/calendars",
    "The interval between comparable points in the seasonal cycle is not a whole number of days. Calendar rules therefore alternate common years with occasional longer years. The Gregorian rule is intended to keep dates roughly aligned with seasons over many centuries.",
    "An astronomer's description of time and a civil calendar solve different problems. Scientific clocks need uniform units, while a calendar must organize days people can agree on. A leap day is a way to make those practical days keep pace with a slow astronomical drift."],
  ["Why standard units matter", "General knowledge", "https://www.nist.gov/pml/owm/metric-si/si-units",
    "A measurement must travel between people and places without losing its meaning. Standard units let a lab in one country compare its results with measurements made in another. Defining units through physical constants gives laboratories a common basis for realizing them.",
    "An agreed unit does not settle how good a measurement is. A result still needs a method and an uncertainty. The combination of a stable unit and a defensible estimate of uncertainty lets other people decide whether two measured values are meaningfully different."],
  ["How a watershed connects places", "General knowledge", "https://www.usgs.gov/special-topics/water-science-school/science/watersheds-and-drainage-basins",
    "A watershed is the area whose water tends to drain to a common outlet. Small watersheds are nested within larger ones, so actions far upstream can affect water quality and flow well beyond a town's boundaries.",
    "The invisible part of this geography is often the most important. Groundwater, soil, and vegetation change how quickly water moves. Knowing which basin a place lies in supplies useful context for floods, droughts, and decisions about protecting drinking water."],
];

const readingBackground = {
  Switzerland: ["How a federal vote is decided", "Swiss civics", "https://www.ch.ch/en/political-system/political-rights/right-to-vote/",
    "Swiss direct democracy includes ballots on proposals at different levels of government. At the federal level a popular initiative seeks a constitutional change. A referendum serves a different purpose, giving voters a say on an existing measure when the relevant requirements are met.",
    "When following a result, look at the type of vote and the level of government before comparing headline percentages. Constitutional measures requiring approval by both voters and cantons call for a different reading from a measure decided by the popular vote alone."],
  World: ["A practical way to compare world news", "World affairs background", "https://ourworldindata.org/faqs",
    "One headline may report a raw number of people while another gives a rate. Either can be informative. The distinction matters because countries differ in population and reports may cover different time periods. A rate can be the more appropriate tool for comparing how common something is.",
    "When statistics look contradictory, identify the unit, denominator, geography, and period before drawing conclusions. Those four questions clarify reports on migration, public health, employment, and disasters. They also reveal when a comparison needs better data."],
  Technology: ["What a model test should tell you", "AI and computer science background", "https://developers.google.com/machine-learning/crash-course/overfitting/overfitting",
    "Predictive models are trained on examples and then applied to future cases. A test set can help estimate how they will perform on data they have not seen. That estimate is informative when the test matches the task and is kept separate from model selection.",
    "A useful report states the comparison baseline, the source of test data, and the cases in which a system fails. The question to ask of an impressive score is how much passes over to the conditions in which someone will actually use the system."],
  Science: ["Why experimental groups need a fair comparison", "Science background", "https://www.itl.nist.gov/div898/handbook/pri/section3/pri331.htm",
    "An experiment is meant to separate the effect of a change from other explanations. Random assignment can distribute many confounding differences across groups. The result is an estimate with uncertainty, so a small study can still produce unequal groups and unstable effects.",
    "Researchers therefore care about the design, the number of observations, and what was measured before looking at the result. Checking those details is often more informative than starting with whether a single number crossed a conventional threshold."],
  History: ["What an archive can leave out", "History background", "https://www.loc.gov/programs/teachers/getting-started-with-primary-sources/",
    "An archive records what someone created, what others kept, and what later institutions catalogued. Government records and correspondence can give unusually close access to some events. The same collection may tell us much less about people who could not afford to write or who had little reason to leave an official record.",
    "Historians compare sources with different reasons for being made. Careful reading asks whose evidence survives, what the original audience expected, and which conclusions need a second kind of evidence."],
};

function editorialFor(date = new Date()) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  return {
    ...dailyIdeas[day % dailyIdeas.length],
    fossil: fossilFeatures[day % fossilFeatures.length],
    knowledge: knowledgeFeatures[(day + Math.floor(day / 4)) % knowledgeFeatures.length],
  };
}
