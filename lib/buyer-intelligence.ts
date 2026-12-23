export type BusinessProfile = {
  businessName: string;
  pageTitle: string;
  industry: string;
  description: string;
  keywords: string[];
};

export type BuyerStrategy = {
  businessModel: string;
  buyerSegments: string[];
  searchQueries: string[];
  rationale: string;
};

export function buildBuyerStrategy(profile: BusinessProfile, sourceHost: string): BuyerStrategy {
  const signal = [profile.businessName, profile.pageTitle, profile.industry, profile.description, ...profile.keywords].join(" ").toLowerCase();
  const identity = profile.businessName || sourceHost;
  const offer = profile.description || profile.keywords.join(", ") || profile.industry || "the listed products and services";
  const isAiDirectory = /(ai tools?|artificial intelligence|prompt librar|software directory|tools directory|ai product directory)/i.test(signal)
    && /(directory|listing|marketplace|prompt librar|tools?)/i.test(signal);

  if (isAiDirectory) {
    const buyerSegments = [
      "Independent AI SaaS vendors and software product companies",
      "AI tool founders and newly launched AI startups",
      "Niche AI product makers in writing, coding, design, research, education and productivity",
    ];
    return {
      businessModel: "AI product discovery and distribution directory",
      buyerSegments,
      rationale: "The directory needs supply-side customers: AI product owners who benefit from qualified discovery, visibility and referral traffic. General end users and other directories are not the primary buyer.",
      searchQueries: [
        "Find official homepages of independent AI SaaS vendors and companies selling their own AI software products. Include product categories such as AI writing, coding assistants, design, research, productivity and education. These vendors may benefit from being listed in an AI tools discovery directory. Exclude directories, marketplaces, review sites, listicles, blogs, news and social profiles.",
        "Find small and growing AI startups that have launched their own AI application or software product and maintain an official product or company website. Prioritize founders and product publishers who may seek additional distribution and discovery. Exclude AI tool directories, aggregators, agencies without a product, articles and comparison pages.",
        "Find niche AI software makers and independent product studios publishing proprietary AI tools for business, creators, developers, students and teams. Return each vendor's official homepage only; exclude directories, resellers, review websites, news and pages that only mention third-party tools.",
      ],
    };
  }

  if (/professional services|agency|consult|marketing|design|development|accounting|legal/i.test(signal)) {
    const buyerSegments = ["Growing businesses that need external specialist support", "Startups without an in-house team for the offered service", "SMBs actively expanding or modernizing operations"];
    return {
      businessModel: "Business-to-business specialist services",
      buyerSegments,
      rationale: "Likely buyers are organizations with a capability gap or a current growth project matching the service offering.",
      searchQueries: [
        `Find companies likely to purchase ${offer} from ${identity}. Prioritize growing businesses and SMEs with an evident need for this service; return official company websites, not directories or articles.`,
        `Find startups and established small businesses seeking external ${profile.industry || offer} support, agencies or specialist vendors. Return official company homepages and exclude service providers that compete with ${identity}.`,
        `Find organizations announcing expansion, launches or projects that create demand for ${offer}. Return the official organization website and explain the likely need.`,
      ],
    };
  }

  if (/e-commerce|retail|food|hospitality/i.test(signal)) {
    const buyerSegments = ["Retailers and direct-to-consumer brands", "Online sellers and marketplace merchants", "Wholesalers and distribution businesses"];
    return {
      businessModel: "Commerce and retail offering",
      buyerSegments,
      rationale: "Potential buyers are merchants, brands and distributors whose catalog, sales channel or operations match the offer.",
      searchQueries: [
        `Find retailers and direct-to-consumer brands likely to buy ${offer}. Return official business websites and prioritize companies with matching products or operating needs.`,
        `Find online sellers, ecommerce operators and marketplace merchants that could use ${offer}. Exclude directories, blogs and unrelated vendors.`,
        `Find wholesalers, distributors and retail groups with a clear business fit for ${offer}. Return official company homepages.`,
      ],
    };
  }

  if (/manufacturing|wholesale|industrial/i.test(signal)) {
    const buyerSegments = ["Manufacturers and OEMs", "Distributors and wholesale buyers", "Industrial contractors and procurement teams"];
    return {
      businessModel: "Industrial and supply-chain offering",
      buyerSegments,
      rationale: "Likely buyers are organizations that procure, distribute, integrate or use the relevant industrial product or service.",
      searchQueries: [
        `Find manufacturers and OEMs that may procure or use ${offer}. Return official company websites and relevant business context.`,
        `Find distributors, wholesalers and industrial suppliers that may purchase or distribute ${offer}. Exclude directories and marketplace profiles.`,
        `Find contractors and industrial organizations with projects or operations that could require ${offer}. Return official company homepages.`,
      ],
    };
  }

  const buyerSegments = [
    `Organizations with a direct operational need for ${offer}`,
    `SMBs and growth-stage companies in ${profile.industry || "the relevant industry"}`,
    "Decision-making organizations with a clear product or service fit",
  ];
  return {
    businessModel: profile.industry || "General business offering",
    buyerSegments,
    rationale: "The buyer strategy is inferred from the supplied website description, industry and keywords. Results should demonstrate a direct need for the offering rather than merely mention the source business.",
    searchQueries: [
      `Find organizations likely to buy or use ${offer}. Business: ${identity}. Industry: ${profile.industry}. Return official company websites and a short reason for fit; exclude directories, articles and the source business.`,
      `Find small and mid-sized companies with a clear operational need for ${offer} in ${profile.industry || "the relevant market"}. Prioritize potential customers, not competitors or content pages.`,
      `Find organizations publicly showing demand, projects or business activities that make ${offer} relevant. Return official homepages and evidence of fit.`,
    ],
  };
}
