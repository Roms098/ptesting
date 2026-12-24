//! Dreadlings on Builda's server: what a player owns and how it changes. The numbers live in `config/`,
//! written from `../rules.js` by `node rules.js`. Guide: `md_agent_logic.md` (`builda check`, line `skill-topic-logic=`).
use cysj_logic_sdk::prelude::*;
use serde::{Deserialize, Serialize};

const RECEIPTS: usize = 20;
/// Longest settings text, in bytes.
const PREFS: usize = 1000;
const DAY: i64 = 86_400_000;
/// Every player's points. One index holds 10 000 players; past that it needs sharding (guide: "Big leaderboard").
const BOARD: &str = "points";
/// When each player was last seen, in seconds. Someone seen within `SEEN` seconds is online; the game checks in every 45.
const HERE: &str = "here";
const SEEN: i64 = 100;
/// Who is looking for an online opponent, by when they last said so, in seconds. The game repeats it every 20.
/// Also the topic that tells every open game how many there are.
const SEEK: &str = "seek";
const SEEKING: i64 = 45;

#[derive(LogicObject, Clone, Default)]
pub struct Save {
    pub ready: bool,
    pub candy: i64,
    /// Rivals beaten, which is also the number of the next one.
    pub won: i64,
    /// Eight creature ids joined by commas (stored objects cannot hold a list).
    pub team: String,
    /// Level of every creature the player owns.
    pub lv: Map<String, i64>,
    /// The one-time present was handed over. New stored fields must be Option: older saves lack them.
    pub welcomed: Option<bool>,
    /// Kinds of pack bought before, joined by commas. The first of each kind guarantees a good card.
    pub firsts: Option<String>,
    /// Doubles kept for levelling up.
    pub copies: Option<Map<String, i64>>,
    /// Name, language, sound and tips seen, as the game's own JSON. The server only keeps it: a new version of the game starts with empty device storage.
    pub prefs: Option<String>,
}

/// The latest ladder match. Only one can pay out, and only once.
#[derive(LogicObject, Clone, Default)]
pub struct Run {
    pub id: String,
    pub foe: i64,
    pub started_ms: i64,
    pub paid: bool,
    pub gain: i64,
    pub first: bool,
    pub gift: String,
}

/// Recent pack purchases, so that repeating a request shows the same cards instead of buying again.
#[derive(LogicObject, Clone, Default)]
pub struct Receipts {
    pub count: i64,
    pub by: Map<String, Receipt>,
}
#[derive(LogicObject, Clone, Default)]
pub struct Receipt {
    pub nr: i64,
    /// "creature:from:to:copies" per card, joined by commas.
    pub cards: String,
}

/// Online battles paid today. The latest one is remembered, so a repeated report pays nothing.
#[derive(LogicObject, Clone, Default)]
pub struct Duels {
    pub day: i64,
    pub n: i64,
    pub last: String,
    pub gain: i64,
}

/// Ranking points and what missions count. `got` lists the missions already paid, joined by commas.
#[derive(LogicObject, Clone, Default)]
pub struct Quest {
    pub points: i64,
    pub day: i64,
    pub fights: i64,
    pub wins: i64,
    pub duels: i64,
    pub total: i64,
    pub got: String,
    /// Daily present: the last day it was taken and how many were taken.
    pub login_day: Option<i64>,
    pub logins: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Num {
    candy: i64,
    welcome: i64,
    /// Candy per day of a week of presents; the last day is a pack instead.
    daily: Vec<i64>,
    daily_pack: i64,
    team: usize,
    max_lv: i64,
    lv_base: i64,
    lv_step: i64,
    need_step: i64,
    /// Copies a double brings, per rarity.
    copies: Vec<i64>,
    full: i64,
    dup_gift: i64,
    first: i64,
    first_step: i64,
    again: i64,
    again_step: i64,
    lose: i64,
    min_ms: i64,
    duel_win: i64,
    duel_lose: i64,
    duel_cap: i64,
    pt_win: i64,
    pt_step: i64,
    pt_lose: i64,
    pt_duel: i64,
    pt_duel_lose: i64,
    pt_cap: i64,
    start: Vec<String>,
}
#[derive(Deserialize)]
struct Pack {
    price: i64,
    n: usize,
    odds: Vec<u64>,
    sure: bool,
    /// The least rarity of the last card in the first pack of this kind a player buys.
    first: usize,
}
#[derive(Deserialize)]
struct Mission {
    stat: String,
    need: i64,
    pack: i64,
    daily: bool,
}
#[derive(Deserialize)]
struct Rival {
    gift: Option<String>,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct State {
    pub candy: i64,
    pub won: i64,
    pub team: Vec<String>,
    pub lv: Map<String, i64>,
    pub firsts: Vec<i64>,
    pub copies: Map<String, i64>,
    /// Id of the latest ladder match, empty before the first.
    pub run: String,
    /// The player's settings, empty until they first change one.
    pub prefs: String,
    pub points: i64,
    pub q: Counts,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Counts {
    pub day: i64,
    pub fights: i64,
    pub wins: i64,
    pub duels: i64,
    pub total: i64,
    pub got: Vec<i64>,
    pub login_day: i64,
    pub logins: i64,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Claim {
    pub mission: i64,
    pub id: String,
}
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Place {
    pub id: String,
    pub points: i64,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct LevelUp {
    pub k: String,
    pub to: i64,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Buy {
    pub pack: i64,
    pub id: String,
}
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Card {
    pub k: String,
    pub from: i64,
    pub to: i64,
    /// Copies added.
    pub n: i64,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Bought {
    pub me: State,
    pub got: Vec<Card>,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Finish {
    pub id: String,
    pub win: bool,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct DuelDone {
    #[serde(rename = "match")]
    pub id: String,
    pub win: bool,
}
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct DuelPaid {
    pub gain: i64,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Paid {
    pub me: State,
    pub gain: i64,
    pub first: bool,
    pub gift: Option<String>,
}

fn row<T: serde::de::DeserializeOwned>(ctx: &Ctx, table: &str, key: &str) -> Result<T, Reject> {
    ctx.config(table, key).ok_or_else(|| Reject::new("unknown_row"))
}

/// Player's save, match and receipts. Every command answers with the new state, so the client never works it out.
#[actor(player)]
pub struct Player {
    #[key]
    save: Key<Save>,
    #[key]
    run: Key<Run>,
    #[key]
    receipts: Key<Receipts>,
    #[key]
    duels: Key<Duels>,
    #[key]
    quest: Key<Quest>,
}

impl Player {
    /// The numbers, after giving a new player the starting set.
    fn open(&mut self, ctx: &Ctx) -> Result<Num, Reject> {
        let num: Num = row(ctx, "num", "all")?;
        if !self.save.ready {
            *self.save = Save {
                ready: true,
                candy: num.candy,
                won: 0,
                team: num.start[..num.team].join(","),
                lv: num.start.iter().map(|k| (k.clone(), 1)).collect(),
                welcomed: None,
                firsts: None,
                copies: None,
                prefs: None,
            };
        }
        // Every player, new or old, gets the present once.
        if self.save.welcomed.is_none() {
            self.save.welcomed = Some(true);
            self.save.candy += num.welcome;
        }
        let day = ctx.now_ms() / DAY;
        if self.quest.day != day {
            let daily = |i: &str| row::<Mission>(ctx, "missions", i).map_or(true, |m| m.daily);
            let got = self.quest.got.split(',').filter(|i| !i.is_empty() && !daily(i)).collect::<Vec<_>>().join(",");
            let Quest { points, total, login_day, logins, .. } = (*self.quest).clone();
            *self.quest = Quest { points, day, total, got, login_day, logins, ..Quest::default() };
        }
        Ok(num)
    }
    /// Counts a finished battle for missions and, for the first `pt_cap` a day, for the ranking.
    fn tally(&mut self, ctx: &mut Ctx, num: &Num, win: bool, points: i64) {
        if self.quest.fights < num.pt_cap {
            self.quest.points += points;
            let (me, total) = (ctx.me().id.clone(), self.quest.points);
            if ctx.game_data().sorted_set_score(BOARD, &me, total).fire().is_err() {
                ctx.log("ranking write refused");
            }
        }
        self.quest.fights += 1;
        if win {
            self.quest.wins += 1;
            self.quest.total += 1;
        }
    }
    /// Cards shown before under this request id, so a repeat never draws again.
    fn drawn(&self, id: &str) -> Result<Option<Vec<Card>>, Reject> {
        let safe = id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
        if !(8..=40).contains(&id.len()) || !safe {
            return Err(Reject::new("bad_id"));
        }
        Ok(self.receipts.by.get(id).map(|seen| {
            let got = seen.cards.split(',').filter_map(|c| {
                let mut p = c.split(':');
                Some(Card { k: p.next()?.into(), from: p.next()?.parse().ok()?, to: p.next()?.parse().ok()?, n: p.next().and_then(|n| n.parse().ok()).unwrap_or(0) })
            });
            got.collect()
        }))
    }
    /// Opens a pack that is already paid for.
    fn draw(&mut self, ctx: &mut Ctx, num: &Num, pack: &Pack, id: String, least: usize) -> Result<Vec<Card>, Reject> {
        let mut got = Vec::new();
        for j in 0..pack.n {
            let mut odds = pack.odds.clone();
            if j + 1 == pack.n {
                odds[..least.max(if pack.sure { 2 } else { 0 })].fill(0);
            }
            let (mut roll, mut rarity) = (ctx.random() % odds.iter().sum::<u64>(), 0);
            while roll >= odds[rarity] {
                roll -= odds[rarity];
                rarity += 1;
            }
            let cards: Vec<String> = row(ctx, "cards", &rarity.to_string())?;
            let k = cards[(ctx.random() % cards.len() as u64) as usize].clone();
            let from = self.save.lv.get(&k).copied().unwrap_or(0);
            let (to, mut n) = (from.max(1), 0);
            if from == 0 {
                self.save.lv.insert(k.clone(), 1);
            } else if from < num.max_lv {
                n = num.copies[rarity];
                *self.save.copies.get_or_insert_with(Map::new).entry(k.clone()).or_insert(0) += n;
            } else {
                self.save.candy += num.full;
            }
            got.push(Card { k, from, to, n });
        }
        self.receipts.count += 1;
        let cards = got.iter().map(|c| format!("{}:{}:{}:{}", c.k, c.from, c.to, c.n)).collect::<Vec<_>>().join(",");
        let nr = self.receipts.count;
        self.receipts.by.insert(id, Receipt { nr, cards });
        self.receipts.by.retain(|_, r| r.nr > nr - RECEIPTS as i64);
        Ok(got)
    }
    fn state(&self) -> State {
        State {
            candy: self.save.candy,
            won: self.save.won,
            team: self.save.team.split(',').map(str::to_string).collect(),
            lv: self.save.lv.clone(),
            copies: self.save.copies.clone().unwrap_or_default(),
            firsts: self.save.firsts.iter().flat_map(|f| f.split(',')).filter_map(|i| i.parse().ok()).collect(),
            run: self.run.id.clone(),
            prefs: self.save.prefs.clone().unwrap_or_default(),
            points: self.quest.points,
            q: Counts {
                day: self.quest.day,
                fights: self.quest.fights,
                wins: self.quest.wins,
                duels: self.quest.duels,
                total: self.quest.total,
                got: self.quest.got.split(',').filter_map(|i| i.parse().ok()).collect(),
                login_day: self.quest.login_day.unwrap_or(0),
                logins: self.quest.logins.unwrap_or(0),
            },
        }
    }
    fn paid(&self) -> Paid {
        let gift = Some(self.run.gift.clone()).filter(|g| !g.is_empty());
        Paid { me: self.state(), gain: self.run.gain, first: self.run.first, gift }
    }
}

#[handlers]
impl Player {
    #[command(callers = [client])]
    fn load(&mut self, ctx: &mut Ctx, _req: ()) -> Result<State, Reject> {
        self.open(ctx)?;
        Ok(self.state())
    }

    /// Names the level wanted, so a repeat never pays twice.
    #[command(callers = [client])]
    fn level_up(&mut self, ctx: &mut Ctx, req: LevelUp) -> Result<State, Reject> {
        let num = self.open(ctx)?;
        let lv = *self.save.lv.get(&req.k).ok_or_else(|| Reject::new("not_owned"))?;
        if lv < req.to {
            if req.to != lv + 1 || req.to > num.max_lv {
                return Err(Reject::new("bad_level"));
            }
            let price = num.lv_base + num.lv_step * lv;
            if self.save.candy < price {
                return Err(Reject::new("too_poor"));
            }
            let need = num.need_step * lv;
            let copies = self.save.copies.get_or_insert_with(Map::new).entry(req.k.clone()).or_insert(0);
            if *copies < need {
                return Err(Reject::new("no_copies"));
            }
            *copies -= need;
            self.save.candy -= price;
            self.save.lv.insert(req.k, req.to);
        }
        Ok(self.state())
    }

    #[command(callers = [client])]
    fn set_prefs(&mut self, ctx: &mut Ctx, prefs: String) -> Result<State, Reject> {
        self.open(ctx)?;
        if prefs.len() > PREFS {
            return Err(Reject::new("bad_prefs"));
        }
        self.save.prefs = Some(prefs);
        Ok(self.state())
    }

    #[command(callers = [client])]
    fn set_team(&mut self, ctx: &mut Ctx, team: Vec<String>) -> Result<State, Reject> {
        let num = self.open(ctx)?;
        let twice = team.iter().enumerate().any(|(i, k)| team[..i].contains(k));
        if team.len() != num.team || twice || !team.iter().all(|k| self.save.lv.contains_key(k)) {
            return Err(Reject::new("bad_team"));
        }
        self.save.team = team.join(",");
        Ok(self.state())
    }

    /// The server picks the cards. `id` is made by the client once per tap and sent again on a retry.
    #[command(callers = [client])]
    fn buy_pack(&mut self, ctx: &mut Ctx, req: Buy) -> Result<Bought, Reject> {
        let num = self.open(ctx)?;
        if let Some(got) = self.drawn(&req.id)? {
            return Ok(Bought { got, me: self.state() });
        }
        let pack: Pack = row(ctx, "packs", &req.pack.to_string())?;
        if self.save.candy < pack.price {
            return Err(Reject::new("too_poor"));
        }
        self.save.candy -= pack.price;
        let nr = req.pack.to_string();
        let mut firsts = self.save.firsts.clone().unwrap_or_default();
        let new = !firsts.split(',').any(|i| i == nr);
        let least = if new { pack.first } else { 0 };
        if new {
            firsts = if firsts.is_empty() { nr } else { format!("{firsts},{nr}") };
            self.save.firsts = Some(firsts);
        }
        let got = self.draw(ctx, &num, &pack, req.id, least)?;
        Ok(Bought { got, me: self.state() })
    }

    /// Hands over a finished mission's pack, once (once a day for the daily ones).
    #[command(callers = [client])]
    fn claim(&mut self, ctx: &mut Ctx, req: Claim) -> Result<Bought, Reject> {
        let num = self.open(ctx)?;
        if let Some(got) = self.drawn(&req.id)? {
            return Ok(Bought { got, me: self.state() });
        }
        let nr = req.mission.to_string();
        let m: Mission = row(ctx, "missions", &nr)?;
        if self.quest.got.split(',').any(|i| i == nr) {
            return Err(Reject::new("claimed"));
        }
        let done = match m.stat.as_str() {
            "fights" => self.quest.fights,
            "wins" => self.quest.wins,
            "duels" => self.quest.duels,
            "total" => self.quest.total,
            _ => self.save.won,
        };
        if done < m.need {
            return Err(Reject::new("not_done"));
        }
        let pack: Pack = row(ctx, "packs", &m.pack.to_string())?;
        let got = self.draw(ctx, &num, &pack, req.id, 0)?;
        self.quest.got = if self.quest.got.is_empty() { nr } else { format!("{},{nr}", self.quest.got) };
        Ok(Bought { got, me: self.state() })
    }

    /// The present for opening the game today. A repeat, or a second try today, pays nothing more.
    #[command(callers = [client])]
    fn daily(&mut self, ctx: &mut Ctx, id: String) -> Result<Bought, Reject> {
        let num = self.open(ctx)?;
        if let Some(got) = self.drawn(&id)? {
            return Ok(Bought { got, me: self.state() });
        }
        let mut got = Vec::new();
        if self.quest.login_day != Some(self.quest.day) {
            let n = self.quest.logins.unwrap_or(0);
            let slot = n as usize % (num.daily.len() + 1);
            match num.daily.get(slot) {
                Some(candy) => self.save.candy += candy,
                None => {
                    let pack: Pack = row(ctx, "packs", &num.daily_pack.to_string())?;
                    got = self.draw(ctx, &num, &pack, id, 0)?;
                }
            }
            self.quest.login_day = Some(self.quest.day);
            self.quest.logins = Some(n + 1);
        }
        Ok(Bought { got, me: self.state() })
    }

    /// Asks for the ranking. The answer comes as two events: `board`, the best fifty, and `rank`, this player's place.
    #[command(callers = [client])]
    fn board(&mut self, ctx: &mut Ctx, _req: ()) -> Result<(), Reject> {
        let me = ctx.me().id.clone();
        ctx.game_data().sorted_range(BOARD).descending().limit(50).on_result("on_board").map_err(|e| Reject::new(e.code()))?;
        ctx.game_data().sorted_rank(BOARD, &me).descending().on_result("on_rank").map_err(|e| Reject::new(e.code()))?;
        Ok(())
    }
    #[game_data_result]
    fn on_board(&mut self, ctx: &mut Ctx, r: GameDataReply) {
        if let Some(page) = r.sorted_page() {
            let list: Vec<Place> = page.items.into_iter().map(|i| Place { id: i.member, points: i.score }).collect();
            ctx.push(Event::new("board").field("list", list));
        }
    }
    #[game_data_result]
    fn on_rank(&mut self, ctx: &mut Ctx, r: GameDataReply) {
        ctx.push(Event::new("rank").field("rank", r.rank()));
    }

    /// "I am here", sent while the game is open. The number of players online comes back as the event `online`.
    /// The first one of a visit also clears out players not seen for a day, so the index stays small.
    #[command(callers = [client])]
    fn here(&mut self, ctx: &mut Ctx, first: bool) -> Result<(), Reject> {
        let (me, now) = (ctx.me().id.clone(), ctx.now_ms() / 1000);
        if ctx.game_data().sorted_set_score(HERE, &me, now).fire().is_err() {
            ctx.log("presence write refused");
        }
        ctx.game_data().sorted_count(HERE).min_score(now - SEEN).on_result("on_here").map_err(|e| Reject::new(e.code()))?;
        if first {
            ctx.game_data().sorted_range(HERE).max_score(now - DAY / 1000).limit(20).on_result("on_gone").map_err(|e| Reject::new(e.code()))?;
        }
        Ok(())
    }
    #[game_data_result]
    fn on_here(&mut self, ctx: &mut Ctx, r: GameDataReply) {
        if let Some(n) = r.count() {
            ctx.push(Event::new("online").field("n", n));
        }
    }
    #[game_data_result]
    fn on_gone(&mut self, ctx: &mut Ctx, r: GameDataReply) {
        let me = ctx.me().id.clone();
        for i in r.sorted_page().map(|p| p.items).unwrap_or_default() {
            if i.member != me && ctx.game_data().sorted_remove(HERE, &i.member).fire().is_err() {
                break;
            }
        }
    }

    /// Looking for an online opponent (true, repeated while it lasts) or not any more (false).
    /// Everyone who follows the topic `seek` hears how many are looking now.
    #[command(callers = [client])]
    fn seek(&mut self, ctx: &mut Ctx, on: bool) -> Result<(), Reject> {
        let (me, now) = (ctx.me().id.clone(), ctx.now_ms() / 1000);
        let done = if on { ctx.game_data().sorted_set_score(SEEK, &me, now).fire().is_ok() } else { ctx.game_data().sorted_remove(SEEK, &me).fire().is_ok() };
        if !done {
            ctx.log("seek write refused");
        }
        ctx.game_data().sorted_count(SEEK).min_score(now - SEEKING).on_result("on_seek").map_err(|e| Reject::new(e.code()))?;
        if on {
            ctx.game_data().sorted_range(SEEK).max_score(now - DAY / 1000).limit(20).on_result("on_quit").map_err(|e| Reject::new(e.code()))?;
        }
        Ok(())
    }
    #[game_data_result]
    fn on_seek(&mut self, ctx: &mut Ctx, r: GameDataReply) {
        if let Some(n) = r.count() {
            ctx.publish(SEEK, Event::new("seek").field("n", n), Delivery::LatestValue);
        }
    }
    /// Clears out searches that never said they were over.
    #[game_data_result]
    fn on_quit(&mut self, ctx: &mut Ctx, r: GameDataReply) {
        for i in r.sorted_page().map(|p| p.items).unwrap_or_default() {
            if ctx.game_data().sorted_remove(SEEK, &i.member).fire().is_err() {
                break;
            }
        }
    }

    /// Opens a ladder match and returns its id. An older unfinished match stops counting.
    #[command(callers = [client])]
    fn start_match(&mut self, ctx: &mut Ctx, foe: i64) -> Result<String, Reject> {
        self.open(ctx)?;
        row::<Rival>(ctx, "rivals", &foe.to_string())?;
        if foe > self.save.won {
            return Err(Reject::new("rival_locked"));
        }
        let id = ctx.new_id();
        *self.run = Run { id: id.clone(), foe, started_ms: ctx.now_ms(), ..Run::default() };
        Ok(id)
    }

    /// An online battle ended. Only the battle server may say so; the first `duel_cap` a day pay candy.
    #[command(callers = [room])]
    fn duel_done(&mut self, ctx: &mut Ctx, req: DuelDone) -> Result<DuelPaid, Reject> {
        let num = self.open(ctx)?;
        if req.id.is_empty() || req.id.len() > 128 {
            return Err(Reject::new("bad_id"));
        }
        if self.duels.last != req.id {
            let day = ctx.now_ms() / DAY;
            let n = if self.duels.day == day { self.duels.n } else { 0 };
            let gain = match (n < num.duel_cap, req.win) {
                (false, _) => 0,
                (true, true) => num.duel_win,
                (true, false) => num.duel_lose,
            };
            self.save.candy += gain;
            *self.duels = Duels { day, n: n + 1, last: req.id, gain };
            self.tally(ctx, &num, req.win, if req.win { num.pt_duel } else { num.pt_duel_lose });
            if req.win {
                self.quest.duels += 1;
            }
        }
        Ok(DuelPaid { gain: self.duels.gain })
    }

    /// Matches are played on the device, so who won is the client's word. The reward is not: it is worked out here,
    /// once per match, and only after as much time as a real match needs.
    #[command(callers = [client])]
    fn finish_match(&mut self, ctx: &mut Ctx, req: Finish) -> Result<Paid, Reject> {
        let num = self.open(ctx)?;
        if req.id.is_empty() || req.id != self.run.id {
            return Err(Reject::new("unknown_match"));
        }
        if self.run.paid {
            return Ok(self.paid());
        }
        if ctx.now_ms() - self.run.started_ms < num.min_ms {
            return Err(Reject::new("too_soon"));
        }
        let n = self.run.foe;
        let first = req.win && n == self.save.won;
        let mut gain = match (req.win, first) {
            (true, true) => num.first + n * num.first_step,
            (true, false) => num.again + n * num.again_step,
            _ => num.lose,
        };
        if first {
            self.save.won += 1;
            if let Some(g) = row::<Rival>(ctx, "rivals", &n.to_string())?.gift {
                if self.save.lv.contains_key(&g) {
                    gain += num.dup_gift;
                } else {
                    self.save.lv.insert(g.clone(), 1);
                    self.run.gift = g;
                }
            }
        }
        self.tally(ctx, &num, req.win, if req.win { num.pt_win + n * num.pt_step } else { num.pt_lose });
        self.save.candy += gain;
        self.run.paid = true;
        self.run.gain = gain;
        self.run.first = first;
        Ok(self.paid())
    }
}

export_game!(GameLogic { actors: [Player], config_tables: ["num", "packs", "rivals", "cards", "missions"] });
