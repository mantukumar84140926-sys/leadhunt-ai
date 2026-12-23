export type BusinessProfile = {
  businessName: string;
  pageTitle: string;
  industry: string;
  description: string;
  keywords: string[];
  saleType?: "domain" | "website" | "repository" | "full_business";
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

  if (profile.saleType) {
    const strategies: Record<NonNullable<BusinessProfile["saleType"]>, BuyerStrategy> = {
      domain: {
        businessModel: "Domain name sale",
        buyerSegments: ["Domain investors and portfolio owners", "Brand builders and entrepreneurs seeking a matching name", "Companies planning a rebrand or new product launch"],
        rationale: "The selected sale is the domain only. Research prioritizes people and businesses that acquire, develop or need a relevant domain name; the existing website or operating business is not being offered.",
        searchQueries: [
          `Find established domain investment companies and professional domain investors that acquire domain names similar to ${identity}. Return official buyer or portfolio websites, not domain marketplaces or generic articles.`,
          `Find companies, founders and brand studios publicly seeking brandable domains in the ${profile.industry || "relevant"} sector. Prioritize likely end users for a domain-only acquisition related to ${identity}.`,
          `Find domain acquisition firms and corporate naming or rebranding agencies that buy or broker premium domain names. Return official company websites and evidence of domain acquisition activity.`
        ]
      },
      website: {
        businessModel: "Website and domain sale",
        buyerSegments: ["Website investors and digital asset portfolio operators", "Content and niche-site operators expanding their portfolio", "Digital marketing groups acquiring established web properties"],
        rationale: "The offer includes the live website and domain, so likely acquirers are digital asset investors and operators who buy, improve and run websites.",
        searchQueries: [
          `Find digital asset investment firms and website portfolio operators that acquire websites with domains in the ${profile.industry || "relevant"} niche. Return official company websites.`,
          `Find website acquisition companies and online business operators with a track record of buying content sites, niche websites or web properties similar to ${identity}. Exclude listing marketplaces and broker directories.`,
          `Find digital marketing groups and online publishers that acquire established websites to expand their audience, content or traffic portfolio. Return official company homepages and acquisition evidence.`
        ]
      },
      repository: {
        businessModel: "Source code / repository sale",
        buyerSegments: ["Software companies acquiring codebases and developer tools", "Product studios and software agencies seeking reusable IP", "Startup studios and technical founders seeking a codebase to launch"],
        rationale: "The selected asset is the source code or repository. Research focuses on software operators and builders who acquire reusable intellectual property, not general customers for the website.",
        searchQueries: [
          `Find software companies that acquire codebases, developer tools, software intellectual property or small software products in the ${profile.industry || "relevant"} category. Return official company websites.`,
          `Find product studios and software development agencies that acquire reusable code, SaaS codebases or developer assets similar to ${identity}. Exclude job boards, tutorial pages and repository hosting platforms.`,
          `Find startup studios and technical founders that acquire existing software codebases to launch or extend products. Return official company homepages and evidence of acquisitions or portfolio building.`
        ]
      },
      full_business: {
        businessModel: "Full digital business sale",
        buyerSegments: ["Strategic companies and competitors seeking acquisitions", "Digital business holding companies and acquisition entrepreneurs", "Investors and operators acquiring online businesses"],
        rationale: "The selected sale includes the complete business and its transferable assets. Research targets strategic acquirers, digital business buyers and operators who acquire complete online businesses.",
        searchQueries: [
          `Find strategic companies that acquire businesses, products or competitors in the ${profile.industry || "relevant"} sector. Look for acquisition activity, portfolio companies or corporate development teams; return official websites.`,
          `Find digital business holding companies and acquisition entrepreneurs that buy complete online businesses, including brand, website, domain, customer assets and intellectual property. Exclude marketplaces and broker listing pages.`,
          `Find investors and operating groups that acquire small profitable or growth-stage internet businesses similar to ${identity}. Return official buyer websites and evidence of acquisition activity.`
        ]
      }
    };
    return strategies[profile.saleType];
  }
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
