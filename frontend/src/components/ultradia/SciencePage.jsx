import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import UltradiaNav from "./UltradiaNav";
import UltradiaFooter from "./UltradiaFooter";
import JsonLd from "../JsonLd";
import { FocusTogetherGraphic } from "./PublicExplanationGraphics";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

const SECTIONS = [
  {
    title: "What I saw in 500 people",
    paragraphs: [
      "Two patterns showed up over and over.",
      "First, people who committed to a daily action in front of someone else did the action. People who committed to it in private did it about half the time.",
      "Second, people who did their hardest work in a bounded block, at the time of day they told me they were sharpest, got more of it done and quit less.",
      'I want to be straight about what that is and is not. It is 7 years of watching 500 people up close. It is not a controlled study. The people who hire a coach are already the ones who act. I never saw what the same person would have done without me. And "produced more" was units and commission, which I could count, but I never had a control group to count against.',
      "That is why this page exists. My observations are the reason I built UpSprint. The research below is the reason you should trust it.",
    ],
  },
  {
    title: "Finding 1: Hard focus has a cost. Bounded blocks and real breaks pay it back.",
    paragraphs: [
      { label: "The research.", text: " Your body runs on rhythms shorter than a day. Hormones pulse. Alertness rises and falls. Sleep cycles every 80 to 100 minutes. Nathaniel Kleitman, who co-discovered REM sleep, proposed in 1963 that this rest-and-activity pattern continues while you are awake." },
      "Attention research adds the practical part. Performance on sustained-attention tasks can drop with time on task. In a 2011 experiment, brief switches away from a visual vigilance task prevented that decline (Ariga and Lleras, Cognition). A 2022 meta-analysis of micro-breaks lasting up to 10 minutes found small improvements in reported energy and fatigue, but no significant improvement in overall performance. Longer breaks within that range were associated with better performance (Albulescu et al., PLOS ONE). Neither study tested the 75-minute focus and 15-minute recovery structure.",
      "A break only counts if it changes what you are doing. Stand up. Move. Look at something far away. Email is not a break.",
      { label: "In UpSprint.", text: " A 75-minute focus block followed by 15 minutes of real recovery. Long enough to get past setup and into the work. Short enough to defend from a calendar. I chose that structure for UpSprint. It is not a proven biological period or an ideal timer for everyone. The research supports taking breaks, not these exact durations." },
    ],
  },
  {
    title: "Finding 2: When you sprint matters as much as how long.",
    paragraphs: [
      { label: "The research.", text: " Your chronotype is when your body wants to be awake. It is genetic. A study of 697,828 people tied it to specific clock genes (Jones et al., 2019, Nature Communications). Morning types run about 3 hours ahead of evening types on melatonin timing. It shifts with age, and most adults land in the middle." },
      "The part that matters for work is called the synchrony effect. In 2021 researchers measured working memory, attention, and learning at people's preferred and non-preferred times of day. Performance was measurably better at the preferred time, and the brain was measurably more excitable and more plastic (Salehinejad et al., Nature Communications). The gap between your body clock and your work clock has a name too, social jetlag, and it costs sleep and performance every week (Roenneberg et al., 2019).",
      "This is what I was seeing in my clients. The ones who put prospecting at 7 AM and the ones who put it at 4 PM were not lazy or disciplined. They were early and late types doing the same thing at their own peak.",
      { label: "In UpSprint.", text: " Your first sprint of the day belongs in your peak window. Morning types: within 2 to 4 hours of waking. Evening types: late afternoon into evening. Everyone else: late morning. Put your hardest commitment there and protect it from meetings. Keep your wake time the same 7 days a week. That one habit is the biggest lever on social jetlag there is." },
    ],
  },
  {
    title: "Finding 3: The best in the world stop at about four hours.",
    paragraphs: [
      { label: "The research.", text: " In the most cited study of expert performance, K. Anders Ericsson studied elite violinists. The best of them limited effortful, focused practice to roughly 4 hours a day. They did not out-grind their peers. They rested more and slept more (Ericsson, Krampe, and Tesch-Romer, 1993, Psychological Review)." },
      'This study gets misquoted as "experts work in 90-minute bursts." It does not say that. It says hard focus has a daily ceiling and the people who reach the top respect it.',
      { label: "In UpSprint.", text: " Four cycles a day. When the fourth ends, the day's deep work is done. This is not a wellness feature I added for balance. It is the part of the method with the best evidence behind it." },
    ],
  },
  {
    title: "Finding 4: Deciding in advance is the most proven execution tool in psychology.",
    paragraphs: [
      { label: "The research.", text: ' About 47 percent of people who intend to do something never do it (Sheeran, 2002). The fix with the strongest track record is an if-then plan: "At 8:00 AM, I will open the CRM and call 5 expired listings." A meta-analysis of 94 studies and more than 8,000 participants found this one habit produced a medium-to-large improvement in follow-through, a d of 0.65, over having a goal alone (Gollwitzer and Sheeran, 2006). The effect is largest for discrete, time-bound actions. It has held up through the replication crisis that took down much of the rest of the field.' },
      "The mechanism is simple. You hand the decision to the trigger. When 8:00 arrives you do not decide whether to call. You already did.",
      { label: "In UpSprint.", text: " Every morning you name one action and the time you will do it. UpSprint reminds you at that time, not at a generic hour. You mark it done or not. Thirty days of that is a record of who you are becoming." },
    ],
  },
  {
    title: "Finding 5: People work harder when someone else is there.",
    paragraphs: [
      { label: "The research.", text: " Psychologists have known since 1965 that the presence of another person speeds up simple and practiced work (Zajonc, Science). Being watched, or expecting to report, raises effort. Voluntary commitments with something at stake improve follow-through (Rogers, Milkman, and Volpp, 2014, JAMA). In one small study, people who wrote their goals and sent weekly progress reports to a friend hit 76 percent of them, against 43 percent for people who kept goals in their heads (Matthews, 2015, 267 participants)." },
      "The ADHD community has known this longer under the name body doubling. The first academic survey, 220 people, found 186 of them were more likely to finish a task with another person present (Eagle et al., 2024). In 2025 the first controlled trial tested it. Adults with ADHD worked 27 to 30 percent faster with a partner present. The partner did not have to be human. An AI double worked as well as a person, and the people who found a human stressful preferred it (Ara et al., 2025).",
      "This is the second thing I saw for 7 years. The client who told me the plan on Monday and told a group what happened on Friday did the plan. The client who told only me did it half the time.",
      { label: "In UpSprint.", text: " Live coworking rooms where you sprint next to other people. Small circles where a known group holds you to your daily commitment. Familiar peers make accountability feel like support. Strangers make it feel like a standard. You get both." },
    ],
  },
  {
    title: "What I do not claim",
    paragraphs: [
      "I will not tell you your brain runs on a 90-minute clock. Kleitman proposed a rest-and-activity cycle extending into waking life. That does not establish a universal 90-minute focus clock while you are awake. Sub-daily rhythms are real. A fixed focus timer is not one of them.",
      "I will not quote you a productivity percentage from a vendor survey. The body doubling companies publish numbers like 152 percent. Those are self-reports from their own customers. I built a company on this method and I still will not use them.",
      "I will not call my 500 clients a study. They are the reason I built this. The research above is the reason it works.",
    ],
  },
  {
    title: "What UpSprint measures next",
    paragraphs: [
      "Every sprint and every commitment inside UpSprint is logged. Completion rate. Cycles per day. Whether you were in a room or alone. In 2027 I will publish what the data says, including the parts that do not flatter the method.",
      "Until then, here is the deal. Complete your daily action at least 3 days a week for 30 days. If it did not move your work, you get your money back.",
    ],
  },
  {
    title: "Sources",
    sources: [
      ["Kleitman, Basic Rest-Activity Cycle: ", "https://en.wikipedia.org/wiki/Basic_rest%E2%80%93activity_cycle"],
      ["Ariga and Lleras 2011, Cognition: ", "https://doi.org/10.1016/j.cognition.2010.12.007"],
      ["Albulescu et al. 2022, PLOS ONE: ", "https://doi.org/10.1371/journal.pone.0272460"],
      ["Jones et al. 2019, Nature Communications: ", "https://doi.org/10.1038/s41467-018-08259-7"],
      ["Salehinejad et al. 2021, Nature Communications: ", "https://doi.org/10.1038/s41467-021-24885-0"],
      ["Roenneberg et al. 2019, Biology: ", "https://doi.org/10.3390/biology8030054"],
      ["Ericsson, Krampe, Tesch-Romer 1993, Psychological Review: ", "https://doi.org/10.1037/0033-295X.100.3.363"],
      ["Gollwitzer and Sheeran 2006, Advances in Experimental Social Psychology: ", "https://kops.uni-konstanz.de/handle/123456789/10973"],
      ["Zajonc 1965, Social Facilitation, Science 149:269-274"],
      ["Rogers, Milkman, Volpp 2014, JAMA 311(20):2065-2066"],
      ["Matthews 2015, Dominican University: ", "https://www.dominican.edu/sites/default/files/2020-02/gailmatthews-harvard-goals-researchsummary.pdf"],
      ["Eagle, Baltaxe-Admony, Ringland 2024, ACM Transactions on Accessible Computing 17(3)"],
      ["Ara et al. 2025, arXiv: ", "https://arxiv.org/pdf/2509.12153"],
    ],
  },
];

const SciencePage = ({ user }) => {
  const navigate = useNavigate();
  const isFultonGraceExperience = isFultonGraceHost();

  useEffect(() => {
    const prevTitle = document.title;
    const desc = document.querySelector('meta[name="description"]');
    const prevDesc = desc?.getAttribute("content");
    document.title = isFultonGraceExperience ? "Fulton Grace Focus" : "The research behind UpSprint";
    if (desc) {
      desc.setAttribute("content", isFultonGraceExperience ? "Fulton Grace Focus is a quiet focus workspace for Fulton Grace agents." : "I did not start with the science. I started with people.");
    }
    return () => {
      document.title = prevTitle;
      if (desc && prevDesc != null) desc.setAttribute("content", prevDesc);
    };
  }, [isFultonGraceExperience]);

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://upsprint.io/" },
      { "@type": "ListItem", position: 2, name: "The research behind UpSprint", item: "https://upsprint.io/science" },
    ],
  };

  return (
    <div className="bg-[var(--bg-primary)] text-[color:var(--text-primary)]">
      <JsonLd data={breadcrumbSchema} />
      <UltradiaNav user={user} onSignIn={() => navigate("/auth?mode=login")} />

      <section className="px-6 lg:px-10 pt-16 pb-14 sm:pb-16" data-testid="science-hero">
        <div className="max-w-5xl mx-auto">
          <h1 className="font-display font-normal leading-[0.98] text-[2.5rem] sm:text-[4rem] lg:text-[5rem] tracking-tight" data-testid="science-headline">
            The research behind UpSprint
          </h1>
          <div className="max-w-4xl">
            <p className="mt-10 text-lg sm:text-xl leading-[1.7]">I did not start with the science. I started with people.</p>
            <p className="mt-8 text-lg sm:text-xl leading-[1.7]">For 28 years I have coached entrepreneurs and real estate agents. For the last 7 of those years I ran the same two ideas with more than 500 of them. Work in sprints, placed at the hours you are sharpest. And never do it alone.</p>
            <p className="mt-8 text-lg sm:text-xl leading-[1.7]">The ones who did both produced more. I could see it. I could not prove why.</p>
            <p className="mt-8 text-lg sm:text-xl leading-[1.7]">So I went and read the research. It turns out the two things I kept seeing in the field have names, effect sizes, and decades of studies behind them. This page is what I found, what it says, and what I built with it.</p>
          </div>
        </div>
      </section>

      <section className="px-6 lg:px-10 pb-16 sm:pb-20" aria-label="How the practice fits together">
        <div className="max-w-4xl mx-auto">
          <FocusTogetherGraphic />
        </div>
      </section>

      {SECTIONS.map((section, i) => (
        <section
          key={section.title}
          className={`px-6 lg:px-10 py-16 sm:py-20 ${i % 2 === 0 ? "bg-[var(--section-tint)] border-t border-b border-[var(--border-light)]" : ""}`}
          data-testid={`science-pillar-${i + 1}`}
        >
          <div className="max-w-4xl mx-auto">
            <h2 className="font-display font-normal text-3xl sm:text-4xl lg:text-[3.25rem] leading-[1.08] tracking-tight">
              {section.title}
            </h2>
            {section.paragraphs?.map((paragraph, j) => (
              <p key={j} className="mt-8 text-lg sm:text-xl leading-[1.7]">
                {typeof paragraph === "string" ? paragraph : <><strong>{paragraph.label}</strong>{paragraph.text}</>}
              </p>
            ))}
            {section.sources && (
              <ul className="mt-8 list-disc space-y-3 pl-6 text-base sm:text-lg leading-[1.7]">
                {section.sources.map(([label, url]) => (
                  <li key={label} className="break-words">
                    {label}
                    {url && <a href={url} className="break-all text-[color:var(--accent)] underline hover:text-[color:var(--accent-hover)]">{url}</a>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ))}

      <UltradiaFooter />
    </div>
  );
};

export default SciencePage;