--!strict
-- ANALYTICS COLLECTOR (server only): sends game events to the developer dashboard's database
-- (Supabase Edge Function "ingest"). Setup: docs/ROBLOX_ANALYTICS_INTEGRATION.md
--
-- OFF until BOTH are set: Collector.URL below, and the Roblox Secret "sas_ingest_key"
-- (Creator Dashboard > your game > Secrets; in Studio a Local Secret). The key never leaves the
-- server: Roblox only lets a Secret into a request URL, so the function reads ?key=.
--
-- No player identity is ever sent: no UserIds, names or display names. Daily/weekly/monthly
-- players and retention come from flags kept in each player's own save (data.seen).
--
-- Events are queued (at most MAX_QUEUE; the overflow is counted and reported), sent in batches
-- every SEND_EVERY seconds, retried with back-off when the network or the database is down,
-- and flushed on shutdown. Every event has a random UUID, so a retried batch is never counted twice.
--
-- Sources: Services/Analytics forwards joins, openings, purchases, codes, play rewards, login
-- streak claims and every Credit/Shard flow. start() hooks the rest: leaves, levels, claimed
-- achievements and quests (their notify events), skill unlocks, gear crafting and salvage
-- (wrapping those service functions; return values are passed through untouched), and errors.
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local ScriptContext = game:GetService("ScriptContext")

local Collector = {}

-- Your function's address: "https://<project-ref>.supabase.co/functions/v1/ingest". Empty = off.
Collector.URL = ""
-- Which game this is on the Outer Rim Development dashboard (lowercase letters, digits, dashes).
-- Copying this module into another game: change it there.
Collector.GAME = "spin-a-saber"
local SECRET = "sas_ingest_key"

local STUDIO = RunService:IsStudio()
local ENV = if STUDIO then "studio" else "live"
local SERVER = (if game.JobId ~= "" then game.JobId else "studio-" .. HttpService:GenerateGUID(false)):gsub("[^%w%-]", ""):sub(1, 64)
local MAX_QUEUE = 2000
local BATCH = 400 -- events per request (the function accepts 500)
local SEND_EVERY = 10
local MAX_BACKOFF = 300

local queue: { any } = {}
local dropped, failures = 0, 0
local enabled = false
local configVersion: string? = nil
local joinedAt: { [Player]: number } = {}
local flows: { [string]: { amount: number, n: number } } = {}
local errors: { [string]: { message: string, script: string, count: number } } = {}
local warned: { [string]: boolean } = {}

local function warnOnce(k: string, text: string)
	if not warned[k] then
		warned[k] = true
		warn("[AnalyticsCollector] " .. text)
	end
end

local function finite(n: any): boolean
	return type(n) == "number" and n == n and n ~= math.huge and n ~= -math.huge
end

-- ids, names and labels must match the function's whitelist: letters, digits, space . : + ' ( ) - ! / & ,
local function label(s: any): string
	local t = tostring(s or ""):gsub("[^%w _%.:%+'%(%)%-!/&,]", ""):sub(1, 80)
	return if t == "" then "Other" else t
end

function Collector.enabled(): boolean
	return enabled
end

-- type: one of the event types in docs/ANALYTICS_EVENT_REFERENCE.md; p: its fields
function Collector.track(type_: string, p: any)
	if not enabled then
		return
	end
	if #queue >= MAX_QUEUE then
		dropped += 1
		return
	end
	table.insert(queue, { id = string.lower(HttpService:GenerateGUID(false)), type = type_, ts = DateTime.now().UnixTimestampMillis / 1000, p = p })
end

-- ===================================================================== sending
-- -> "ok" | "retry" (network, rate limit, database down) | "drop" (the function refused the batch)
local function post(events: { any }): string
	local okS, key = pcall(HttpService.GetSecret, HttpService, SECRET)
	if not okS then
		warnOnce("secret", "secret '" .. SECRET .. "' not found - nothing is sent (see ROBLOX_ANALYTICS_INTEGRATION.md)")
		return "retry"
	end
	local okE, body = pcall(HttpService.JSONEncode, HttpService, { v = 1, game = Collector.GAME, server = SERVER, env = ENV, placeVersion = game.PlaceVersion, events = events })
	if not okE then
		warnOnce("encode", "a batch couldn't be encoded and was dropped: " .. tostring(body))
		return "drop"
	end
	local ok, res = pcall(HttpService.RequestAsync, HttpService, {
		Url = key:AddPrefix((Collector.URL:gsub("[?/]+$", "")) .. "?key="),
		Method = "POST",
		Headers = { ["Content-Type"] = "application/json" },
		Body = body,
	})
	if ok and res.Success then
		return "ok"
	end
	local code = if ok then res.StatusCode else 0
	if code == 400 or code == 401 or code == 413 then
		warnOnce("refused" .. code, "the dashboard refused a batch (" .. code .. " " .. tostring(res.Body):sub(1, 120) .. ") - it was dropped")
		return "drop"
	end
	warnOnce("retry", "sending failed (" .. (if ok then code .. " " .. tostring(res.Body):sub(1, 80) else tostring(res)) .. ") - will retry")
	return "retry"
end

local sending = false
local function sendSome(maxBatches: number): boolean -- false = stopped on a failure
	if sending then
		return true
	end
	sending = true
	local good = true
	for _ = 1, maxBatches do
		if #queue == 0 then
			break
		end
		local n = math.min(BATCH, #queue)
		local batch = table.move(queue, 1, n, 1, {})
		local result = post(batch)
		if result == "retry" then
			failures += 1
			good = false
			break
		end
		-- sent or refused: take those events off the front (new events may have been added behind them)
		for _ = 1, n do
			table.remove(queue, 1)
		end
	end
	sending = false
	return good
end

-- ===================================================================== aggregates (once a minute)
-- Bench income is paid every second for every player, so flows are summed per source per minute.
-- key = "ci:" / "co:" / "si:" / "so:" .. label (the keys Services/Analytics already uses)
function Collector.flow(key: string, amount: number)
	if not enabled or not finite(amount) or amount <= 0 then
		return
	end
	local f = flows[key]
	if f then
		f.amount += amount
		f.n += 1
	else
		flows[key] = { amount = amount, n = 1 }
	end
end

local function flushFlows()
	local list = flows
	flows = {}
	for key, f in list do
		local c, d, src = key:match("^([cs])([io]):(.+)$")
		if c then
			Collector.track("currency.flow", { currency = if c == "c" then "credits" else "shards", dir = if d == "i" then "in" else "out", source = label(src), amount = f.amount, n = math.clamp(f.n, 1, 1e9) })
		end
	end
	local errs = errors
	errors = {}
	for _, e in errs do
		Collector.track("error", e)
	end
end

local function heartbeat(DataService: any)
	local cash, shards = {}, 0
	for _, pl in Players:GetPlayers() do
		local prof = DataService.get(pl)
		local d = prof and prof.data
		if d and finite(d.cash) then
			table.insert(cash, math.max(0, d.cash))
			shards += if finite(d.shards) then math.max(0, d.shards) else 0
		end
	end
	table.sort(cash)
	local total = 0
	for _, c in cash do
		total += c
	end
	local n = #cash
	local p: any = { players = #Players:GetPlayers(), uptime = math.floor(time()), queueDropped = dropped, sendFailures = failures }
	if n > 0 then
		p.creditsOnline = total
		p.creditsMean = total / n
		p.creditsMedian = if n % 2 == 1 then cash[(n + 1) // 2] else (cash[n // 2] + cash[n // 2 + 1]) / 2
		p.shardsOnline = shards
	end
	Collector.track("server.heartbeat", p)
end

-- ===================================================================== players (no identity)
-- data.seen = { d = last UTC day, w = last week, m = "YYYY-MM", f = first day (new players only) }
function Collector.join(player: Player, data: any, newPlayer: boolean)
	joinedAt[player] = os.clock()
	if not data then
		return
	end
	local now = os.time()
	local today = now // 86400
	local week = (today + 3) // 7 -- weeks start on Monday (1 Jan 1970 was a Thursday)
	local month = os.date("!%Y-%m", now)
	local s = if type(data.seen) == "table" then data.seen else {}
	local p: any = { newPlayer = newPlayer, firstToday = s.d ~= today, firstThisWeek = s.w ~= week, firstThisMonth = s.m ~= month, players = #Players:GetPlayers() }
	if newPlayer and not s.f then
		s.f = today
	end
	if type(s.f) == "number" then -- only players first seen after this shipped: older saves have no real first day
		p.daysSinceFirst = math.max(0, today - s.f)
	end
	s.d, s.w, s.m = today, week, month
	data.seen = s
	Collector.track("session.join", p)
end

-- ===================================================================== game config
-- Sabers, rarities, modifiers and every cache's exact odds, so the dashboard can name things and
-- compare what dropped with what should have. Sent once per server start; stored once per version.
local function sendConfig()
	local Shared = game.ReplicatedStorage.Shared
	local Sabers = require(Shared.Sabers) :: any
	local Rarities = require(Shared.Rarities) :: any
	local Caches = require(Shared.Caches) :: any
	local Mods = require(Shared.CrystalModifiers) :: any
	local secret = Rarities.byId.Secret.order
	local c: any = { sabers = {}, rarities = {}, caches = {}, mods = {} }
	for _, s in Sabers.list do
		table.insert(c.sabers, { s.id, s.name, s.rarity, s.income })
	end
	for _, r in Rarities.list do
		-- dark tiers (Secret and up) are shown in their glow colour, as the game does
		table.insert(c.rarities, { r.id, r.name, r.order, "#" .. (if r.order >= secret then r.glow else r.color):ToHex() })
	end
	for _, cache in Caches.list do
		local out = {}
		for _, o in Caches.outcomes(cache.id) do
			table.insert(out, { o.id, o.chance })
		end
		table.insert(c.caches, { id = cache.id, name = cache.name, outcomes = out })
	end
	for _, e in Mods.odds().entries do
		table.insert(c.mods, { e.id, e.name, e.chance * 100 })
	end
	local json = HttpService:JSONEncode(c)
	local h = 5381
	for i = 1, #json do
		h = (h * 33 + string.byte(json, i)) % 2147483647
	end
	configVersion = string.format("v%d-%08x", game.PlaceVersion, h)
	c.version = configVersion
	Collector.track("config.snapshot", c)
end

function Collector.configVersion(): string?
	return configVersion
end

-- Studio tests only (through ServerStorage._Test): what is waiting to be sent, and a way to switch
-- collecting on without a real address. With no "sas_ingest_key" secret nothing is ever sent.
function Collector._peek(): ({ any }, number, number)
	return table.clone(queue), dropped, failures
end
function Collector._studioStart()
	if STUDIO and not enabled then
		Collector.URL = "https://example.invalid/functions/v1/ingest"
		Collector.start()
	end
end

-- ===================================================================== hooks
-- Wraps a service function to report what it did; the original's results are returned unchanged
-- and a reporting error can never reach the caller.
local function wrap(mod: any, name: string, report: (any, any, any) -> ())
	local original = mod[name]
	mod[name] = function(...)
		local args = { ... }
		local before: any = nil
		if mod.__collectorBefore and mod.__collectorBefore[name] then
			before = mod.__collectorBefore[name](...)
		end
		local results = table.pack(original(...))
		pcall(report, args, results, before)
		return table.unpack(results, 1, results.n)
	end
end

local function hook(DataService: any)
	local Services = script.Parent
	local Sabers = require(game.ReplicatedStorage.Shared.Sabers) :: any
	local ProgressService = require(Services.ProgressService) :: any
	local QuestService = require(Services.QuestService) :: any
	local SkillService = require(Services.SkillService) :: any
	local EquipmentService = require(Services.EquipmentService) :: any
	local CacheService = require(Services.CacheService) :: any

	ProgressService.leveled.Event:Connect(function(_player, from, to)
		if finite(from) and finite(to) and to > from then
			Collector.track("progress.level", { from = math.floor(from), to = math.floor(to) })
		end
	end)
	ProgressService.notify.Event:Connect(function(_player, kind, _text, extra)
		if kind == "achievementClaimed" and type(extra) == "table" and extra.id then
			Collector.track("progress.achievement", { id = label(extra.id) })
		end
	end)
	QuestService.notify.Event:Connect(function(_player, kind, _text, extra)
		if kind == "questClaimed" and type(extra) == "table" and type(extra.key) == "string" then
			Collector.track("progress.quest", { key = label(extra.key), kind = label(extra.key:match("^(%a+):") or extra.key) })
		end
	end)
	wrap(SkillService, "unlock", function(args, r)
		local res = r[1]
		if type(res) == "table" and res.ok and not res.replay and finite(res.rank) then
			Collector.track("progress.skill", { node = label(args[3]), rank = math.floor(res.rank) })
		end
	end)
	wrap(EquipmentService, "craft", function(args, r)
		local res = r[1]
		if type(res) == "table" and res.ok and not res.replay and type(res.id) == "string" then
			Collector.track("gear.craft", { item = label(res.id) })
		end
	end)
	-- single salvage: read the saber's rarity before it leaves the inventory
	CacheService.__collectorBefore = {
		salvage = function(player, uid)
			local prof = DataService.get(player)
			local item = prof and type(uid) == "string" and prof.data.inventory[uid]
			local spec = item and Sabers.byId[item.id]
			return spec and spec.rarity
		end,
	}
	wrap(CacheService, "salvage", function(_args, r, rarity)
		if r[1] == true then
			Collector.track("gear.salvage", { rarity = label(rarity or "Unknown"), count = 1, credits = if finite(r[3]) then math.max(0, r[3]) else 0 })
		end
	end)
	wrap(CacheService, "salvageMany", function(_args, r)
		local res = r[1]
		if type(res) == "table" and res.ok and finite(res.count) and res.count >= 1 then
			Collector.track("gear.salvage", { rarity = "Bulk", count = math.floor(res.count), credits = if finite(res.credits) then math.max(0, res.credits) else 0 })
		end
	end)
	wrap(CacheService, "salvageSpare", function(args, r)
		if r[1] == true and finite(r[3]) and r[3] >= 1 then
			Collector.track("gear.salvage", { rarity = label("Spares up to " .. tostring(args[2])), count = math.floor(r[3]), credits = if finite(r[4]) then math.max(0, r[4]) else 0 })
		end
	end)

	Players.PlayerRemoving:Connect(function(player)
		local t = joinedAt[player]
		joinedAt[player] = nil
		if t then
			Collector.track("session.leave", { seconds = math.clamp(math.floor(os.clock() - t), 0, 7 * 86400), players = math.max(0, #Players:GetPlayers() - 1) })
		end
	end)

	-- server script errors, grouped by message + script for a minute (at most 20 different ones)
	ScriptContext.Error:Connect(function(message, _trace, scr)
		local m = tostring(message):sub(1, 300)
		local s = if scr then scr:GetFullName():sub(1, 120) else "unknown"
		local k = s .. "|" .. m
		local e = errors[k]
		if e then
			e.count += 1
		else
			local n = 0
			for _ in errors do
				n += 1
			end
			if n < 20 then
				errors[k] = { message = if m == "" then "(no message)" else m, script = s, count = 1 }
			end
		end
	end)
end

-- ===================================================================== start
function Collector.start()
	if Collector.URL == "" then
		return -- off: the dashboard isn't set up yet
	end
	if not HttpService.HttpEnabled then
		warn("[AnalyticsCollector] Allow HTTP Requests is off (Game Settings > Security) - nothing is sent")
		return
	end
	local DataService = require(script.Parent.DataService) :: any
	enabled = true
	pcall(sendConfig)
	hook(DataService)

	task.spawn(function()
		local wait_, minute = SEND_EVERY, os.clock()
		while true do
			task.wait(wait_)
			if os.clock() - minute >= 60 then
				minute = os.clock()
				flushFlows()
				heartbeat(DataService)
			end
			-- back off while sending fails: 10 s, 20 s, 40 s ... up to 5 minutes
			wait_ = if sendSome(3) then SEND_EVERY else math.min(wait_ * 2, MAX_BACKOFF)
		end
	end)
	game:BindToClose(function()
		flushFlows()
		local deadline = os.clock() + 20
		while #queue > 0 and os.clock() < deadline do
			local ok = sendSome(5)
			if not ok or sending then -- failed, or the send loop is mid-request: give it a moment
				task.wait(0.5)
			end
		end
	end)
end

return Collector
