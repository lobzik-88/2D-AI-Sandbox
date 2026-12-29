/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accounts from "../accounts.js";
import type * as admin from "../admin.js";
import type * as agent_conversation from "../agent/conversation.js";
import type * as agent_embeddingsCache from "../agent/embeddingsCache.js";
import type * as agent_memory from "../agent/memory.js";
import type * as aiTown_account from "../aiTown/account.js";
import type * as aiTown_agent from "../aiTown/agent.js";
import type * as aiTown_agentActions from "../aiTown/agentActions.js";
import type * as aiTown_agentApproach from "../aiTown/agentApproach.js";
import type * as aiTown_agentDescription from "../aiTown/agentDescription.js";
import type * as aiTown_agentInputs from "../aiTown/agentInputs.js";
import type * as aiTown_agentOperations from "../aiTown/agentOperations.js";
import type * as aiTown_agentPlan from "../aiTown/agentPlan.js";
import type * as aiTown_agentPrompt from "../aiTown/agentPrompt.js";
import type * as aiTown_agentPromptEn from "../aiTown/agentPromptEn.js";
import type * as aiTown_apples from "../aiTown/apples.js";
import type * as aiTown_board from "../aiTown/board.js";
import type * as aiTown_chronicle from "../aiTown/chronicle.js";
import type * as aiTown_construction from "../aiTown/construction.js";
import type * as aiTown_conversation from "../aiTown/conversation.js";
import type * as aiTown_conversationMembership from "../aiTown/conversationMembership.js";
import type * as aiTown_council from "../aiTown/council.js";
import type * as aiTown_craftObservation from "../aiTown/craftObservation.js";
import type * as aiTown_crafting from "../aiTown/crafting.js";
import type * as aiTown_decisionConcurrency from "../aiTown/decisionConcurrency.js";
import type * as aiTown_events from "../aiTown/events.js";
import type * as aiTown_fishing from "../aiTown/fishing.js";
import type * as aiTown_forage from "../aiTown/forage.js";
import type * as aiTown_game from "../aiTown/game.js";
import type * as aiTown_house from "../aiTown/house.js";
import type * as aiTown_idlePolicy from "../aiTown/idlePolicy.js";
import type * as aiTown_ids from "../aiTown/ids.js";
import type * as aiTown_inputHandler from "../aiTown/inputHandler.js";
import type * as aiTown_inputs from "../aiTown/inputs.js";
import type * as aiTown_insertInput from "../aiTown/insertInput.js";
import type * as aiTown_inventory from "../aiTown/inventory.js";
import type * as aiTown_itemInputs from "../aiTown/itemInputs.js";
import type * as aiTown_itemTypes from "../aiTown/itemTypes.js";
import type * as aiTown_landInputs from "../aiTown/landInputs.js";
import type * as aiTown_lands from "../aiTown/lands.js";
import type * as aiTown_llmHealth from "../aiTown/llmHealth.js";
import type * as aiTown_location from "../aiTown/location.js";
import type * as aiTown_main from "../aiTown/main.js";
import type * as aiTown_mechanicCycle from "../aiTown/mechanicCycle.js";
import type * as aiTown_mechanicCycleTick from "../aiTown/mechanicCycleTick.js";
import type * as aiTown_mechanics from "../aiTown/mechanics.js";
import type * as aiTown_mill from "../aiTown/mill.js";
import type * as aiTown_millInputs from "../aiTown/millInputs.js";
import type * as aiTown_movement from "../aiTown/movement.js";
import type * as aiTown_news from "../aiTown/news.js";
import type * as aiTown_perception from "../aiTown/perception.js";
import type * as aiTown_player from "../aiTown/player.js";
import type * as aiTown_playerDescription from "../aiTown/playerDescription.js";
import type * as aiTown_playerQueue from "../aiTown/playerQueue.js";
import type * as aiTown_playerRecent from "../aiTown/playerRecent.js";
import type * as aiTown_resume from "../aiTown/resume.js";
import type * as aiTown_runReport from "../aiTown/runReport.js";
import type * as aiTown_serverClock from "../aiTown/serverClock.js";
import type * as aiTown_shop from "../aiTown/shop.js";
import type * as aiTown_socialWorks from "../aiTown/socialWorks.js";
import type * as aiTown_starterItems from "../aiTown/starterItems.js";
import type * as aiTown_trading from "../aiTown/trading.js";
import type * as aiTown_voting from "../aiTown/voting.js";
import type * as aiTown_world from "../aiTown/world.js";
import type * as aiTown_worldMap from "../aiTown/worldMap.js";
import type * as constants from "../constants.js";
import type * as crons from "../crons.js";
import type * as engine_abstractGame from "../engine/abstractGame.js";
import type * as engine_historicalObject from "../engine/historicalObject.js";
import type * as engine_queries from "../engine/queries.js";
import type * as exports from "../exports.js";
import type * as http from "../http.js";
import type * as i18n_index from "../i18n/index.js";
import type * as i18n_server from "../i18n/server.js";
import type * as init from "../init.js";
import type * as mapDrafts from "../mapDrafts.js";
import type * as messages from "../messages.js";
import type * as music from "../music.js";
import type * as testing from "../testing.js";
import type * as util_FastIntegerCompression from "../util/FastIntegerCompression.js";
import type * as util_assertNever from "../util/assertNever.js";
import type * as util_asyncMap from "../util/asyncMap.js";
import type * as util_compression from "../util/compression.js";
import type * as util_geometry from "../util/geometry.js";
import type * as util_isSimpleObject from "../util/isSimpleObject.js";
import type * as util_llm from "../util/llm.js";
import type * as util_minheap from "../util/minheap.js";
import type * as util_object from "../util/object.js";
import type * as util_sleep from "../util/sleep.js";
import type * as util_text from "../util/text.js";
import type * as util_types from "../util/types.js";
import type * as util_xxhash from "../util/xxhash.js";
import type * as world from "../world.js";
import type * as worldLifecycle from "../worldLifecycle.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accounts: typeof accounts;
  admin: typeof admin;
  "agent/conversation": typeof agent_conversation;
  "agent/embeddingsCache": typeof agent_embeddingsCache;
  "agent/memory": typeof agent_memory;
  "aiTown/account": typeof aiTown_account;
  "aiTown/agent": typeof aiTown_agent;
  "aiTown/agentActions": typeof aiTown_agentActions;
  "aiTown/agentApproach": typeof aiTown_agentApproach;
  "aiTown/agentDescription": typeof aiTown_agentDescription;
  "aiTown/agentInputs": typeof aiTown_agentInputs;
  "aiTown/agentOperations": typeof aiTown_agentOperations;
  "aiTown/agentPlan": typeof aiTown_agentPlan;
  "aiTown/agentPrompt": typeof aiTown_agentPrompt;
  "aiTown/agentPromptEn": typeof aiTown_agentPromptEn;
  "aiTown/apples": typeof aiTown_apples;
  "aiTown/board": typeof aiTown_board;
  "aiTown/chronicle": typeof aiTown_chronicle;
  "aiTown/construction": typeof aiTown_construction;
  "aiTown/conversation": typeof aiTown_conversation;
  "aiTown/conversationMembership": typeof aiTown_conversationMembership;
  "aiTown/council": typeof aiTown_council;
  "aiTown/craftObservation": typeof aiTown_craftObservation;
  "aiTown/crafting": typeof aiTown_crafting;
  "aiTown/decisionConcurrency": typeof aiTown_decisionConcurrency;
  "aiTown/events": typeof aiTown_events;
  "aiTown/fishing": typeof aiTown_fishing;
  "aiTown/forage": typeof aiTown_forage;
  "aiTown/game": typeof aiTown_game;
  "aiTown/house": typeof aiTown_house;
  "aiTown/idlePolicy": typeof aiTown_idlePolicy;
  "aiTown/ids": typeof aiTown_ids;
  "aiTown/inputHandler": typeof aiTown_inputHandler;
  "aiTown/inputs": typeof aiTown_inputs;
  "aiTown/insertInput": typeof aiTown_insertInput;
  "aiTown/inventory": typeof aiTown_inventory;
  "aiTown/itemInputs": typeof aiTown_itemInputs;
  "aiTown/itemTypes": typeof aiTown_itemTypes;
  "aiTown/landInputs": typeof aiTown_landInputs;
  "aiTown/lands": typeof aiTown_lands;
  "aiTown/llmHealth": typeof aiTown_llmHealth;
  "aiTown/location": typeof aiTown_location;
  "aiTown/main": typeof aiTown_main;
  "aiTown/mechanicCycle": typeof aiTown_mechanicCycle;
  "aiTown/mechanicCycleTick": typeof aiTown_mechanicCycleTick;
  "aiTown/mechanics": typeof aiTown_mechanics;
  "aiTown/mill": typeof aiTown_mill;
  "aiTown/millInputs": typeof aiTown_millInputs;
  "aiTown/movement": typeof aiTown_movement;
  "aiTown/news": typeof aiTown_news;
  "aiTown/perception": typeof aiTown_perception;
  "aiTown/player": typeof aiTown_player;
  "aiTown/playerDescription": typeof aiTown_playerDescription;
  "aiTown/playerQueue": typeof aiTown_playerQueue;
  "aiTown/playerRecent": typeof aiTown_playerRecent;
  "aiTown/resume": typeof aiTown_resume;
  "aiTown/runReport": typeof aiTown_runReport;
  "aiTown/serverClock": typeof aiTown_serverClock;
  "aiTown/shop": typeof aiTown_shop;
  "aiTown/socialWorks": typeof aiTown_socialWorks;
  "aiTown/starterItems": typeof aiTown_starterItems;
  "aiTown/trading": typeof aiTown_trading;
  "aiTown/voting": typeof aiTown_voting;
  "aiTown/world": typeof aiTown_world;
  "aiTown/worldMap": typeof aiTown_worldMap;
  constants: typeof constants;
  crons: typeof crons;
  "engine/abstractGame": typeof engine_abstractGame;
  "engine/historicalObject": typeof engine_historicalObject;
  "engine/queries": typeof engine_queries;
  exports: typeof exports;
  http: typeof http;
  "i18n/index": typeof i18n_index;
  "i18n/server": typeof i18n_server;
  init: typeof init;
  mapDrafts: typeof mapDrafts;
  messages: typeof messages;
  music: typeof music;
  testing: typeof testing;
  "util/FastIntegerCompression": typeof util_FastIntegerCompression;
  "util/assertNever": typeof util_assertNever;
  "util/asyncMap": typeof util_asyncMap;
  "util/compression": typeof util_compression;
  "util/geometry": typeof util_geometry;
  "util/isSimpleObject": typeof util_isSimpleObject;
  "util/llm": typeof util_llm;
  "util/minheap": typeof util_minheap;
  "util/object": typeof util_object;
  "util/sleep": typeof util_sleep;
  "util/text": typeof util_text;
  "util/types": typeof util_types;
  "util/xxhash": typeof util_xxhash;
  world: typeof world;
  worldLifecycle: typeof worldLifecycle;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
