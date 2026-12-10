function readEnvironment(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

const app = {
  domain: {
    production: {
      name: readEnvironment("CHILL_PRODUCTION_DOMAIN"),
    },
  },
  path: "dist",
} as const;

const bingeProductionDomain = readEnvironment("BINGE_PRODUCTION_DOMAIN");
type DeployTarget = "app" | "redirects";
type StaticSiteV2Args = {
  domain: {
    name: string;
    aliases?: readonly string[];
    redirects?: readonly string[];
  };
  notFound: "single-page-application";
  path: string;
  transform?: {
    server?: (args: StaticSiteWorkerArgs) => void;
  };
};
type StaticSiteWorkerArgs = {
  handler?: string;
};
declare const $app: { stage: string };
declare const $config: (config: {
  app(input: { stage: string }): {
    home: "local";
    name: string;
    protect: boolean;
    providers: { cloudflare: string };
    removal: "retain";
  };
  run(): Promise<Record<string, unknown>>;
}) => unknown;
declare const sst: {
  cloudflare: {
    StaticSiteV2: new (name: string, args: StaticSiteV2Args) => { url: unknown };
  };
};
function resolveDeployTarget(): DeployTarget {
  const target = process.env.WEB_DEPLOY_TARGET;
  if (target === "app" || target === "redirects") {
    return target;
  }

  throw new Error("WEB_DEPLOY_TARGET must be set to app or redirects");
}

function requireProductionStage(stage: string) {
  if (stage === "production") {
    return stage;
  }

  throw new Error("SST stage must be production");
}

export default $config({
  app(input) {
    const target = resolveDeployTarget();
    requireProductionStage(input.stage);

    return {
      name: `chill-web-${target}`,
      home: "local",
      providers: {
        cloudflare: "6.15.0",
      },
      protect: true,
      removal: "retain",
    };
  },
  async run() {
    const target = resolveDeployTarget();
    const stage = requireProductionStage($app.stage);

    if (target === "redirects") {
      return {
        target,
        stage,
      };
    }

    const site = new sst.cloudflare.StaticSiteV2("Web", {
      path: app.path,
      domain: {
        ...app.domain.production,
        aliases: [bingeProductionDomain],
      },
      notFound: "single-page-application",
      transform: {
        server(args) {
          args.handler = "src/workers/static-assets.ts";
        },
      },
    });

    return {
      target,
      stage,
      url: site.url,
    };
  },
});
