// The Static Web App's managed Azure Functions (Node.js, programming model
// v4). `npm run build:api` bundles this into api/dist/, which the deploy
// workflow uploads. Azure serves these under /api/.

import { app, type HttpRequest, type HttpResponseInit } from "@azure/functions";
import type { Answer } from "./handlers";
import { callerOf } from "./memory";
import { createService } from "./service";

const service = createService((message) => console.warn(message));

const caller = (request: HttpRequest) => callerOf(request.headers.get("x-forwarded-for"));
const respond = ({ status, headers, body }: Answer): HttpResponseInit => ({ status, headers, body: JSON.stringify(body) });

app.http("entry", {
  route: "entry/{id}",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (request) => respond(await service.entry(caller(request), request.params.id)),
});

app.http("team", {
  route: "team/{id}",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (request) => respond(await service.team(caller(request), request.params.id)),
});

app.http("season", {
  route: "season/{id}",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (request) => respond(await service.season(caller(request), request.params.id)),
});

app.http("live", {
  route: "live",
  methods: ["GET"],
  authLevel: "anonymous",
  // Reads nothing from the request, and has no limit per caller: every visitor polls it, and all of them share one answer.
  handler: async () => respond(await service.live()),
});

app.http("news", {
  route: "news",
  methods: ["GET"],
  authLevel: "anonymous",
  // The same: nothing is read from the request, and everyone shares one answer.
  handler: async () => respond(await service.news()),
});

app.http("rivals", {
  route: "rivals",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (request) => respond(await service.rivals(caller(request), request.query.get("entry"), request.query.get("league"))),
});

app.http("league-history", {
  route: "league-history",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (request) => respond(await service.leagueHistory(caller(request), request.query.get("entry"), request.query.get("league"))),
});
