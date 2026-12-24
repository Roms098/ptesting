//! Dreadlings on Builda's server: what a player owns and how it changes. The numbers live in `config/`,
//! written from `../rules.js` by `node rules.js`. Guide: `md_agent_logic.md` (`builda check`, line `skill-topic-logic=`).
use cysj_logic_sdk::prelude::*;
use serde::{Deserialize, Serialize};

const RECEIPTS: usize = 20;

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
    /// "creature:from:to" per card, joined by commas.
    pub cards: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Num {
    candy: i64,
    team: usize,
    max_lv: i64,
    lv_base: i64,
    lv_step: i64,
    full: i64,
    dup_gift: i64,
    first: i64,
    first_step: i64,
    again: i64,
    again_step: i64,
    lose: i64,
    min_ms: i64,
    start: Vec<String>,
}
#[derive(Deserialize)]
struct Pack {
    price: i64,
    n: usize,
    odds: Vec<u64>,
    sure: bool,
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
    /// Id of the latest ladder match, empty before the first.
    pub run: String,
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
            };
        }
        Ok(num)
    }
    fn state(&self) -> State {
        State {
            candy: self.save.candy,
            won: self.save.won,
            team: self.save.team.split(',').map(str::to_string).collect(),
            lv: self.save.lv.clone(),
            run: self.run.id.clone(),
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
            self.save.candy -= price;
            self.save.lv.insert(req.k, req.to);
        }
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
        let safe = req.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
        if !(8..=40).contains(&req.id.len()) || !safe {
            return Err(Reject::new("bad_id"));
        }
        if let Some(seen) = self.receipts.by.get(&req.id) {
            let got = seen.cards.split(',').filter_map(|c| {
                let mut p = c.split(':');
                Some(Card { k: p.next()?.into(), from: p.next()?.parse().ok()?, to: p.next()?.parse().ok()? })
            });
            return Ok(Bought { got: got.collect(), me: self.state() });
        }
        let pack: Pack = row(ctx, "packs", &req.pack.to_string())?;
        if self.save.candy < pack.price {
            return Err(Reject::new("too_poor"));
        }
        self.save.candy -= pack.price;
        let mut got = Vec::new();
        for j in 0..pack.n {
            let mut odds = pack.odds.clone();
            if pack.sure && j + 1 == pack.n {
                odds[..2].fill(0);
            }
            let (mut roll, mut rarity) = (ctx.random() % odds.iter().sum::<u64>(), 0);
            while roll >= odds[rarity] {
                roll -= odds[rarity];
                rarity += 1;
            }
            let cards: Vec<String> = row(ctx, "cards", &rarity.to_string())?;
            let k = cards[(ctx.random() % cards.len() as u64) as usize].clone();
            let from = self.save.lv.get(&k).copied().unwrap_or(0);
            let to = (from + 1).min(num.max_lv);
            if from == to {
                self.save.candy += num.full;
            } else {
                self.save.lv.insert(k.clone(), to);
            }
            got.push(Card { k, from, to });
        }
        self.receipts.count += 1;
        let cards = got.iter().map(|c| format!("{}:{}:{}", c.k, c.from, c.to)).collect::<Vec<_>>().join(",");
        let nr = self.receipts.count;
        self.receipts.by.insert(req.id, Receipt { nr, cards });
        self.receipts.by.retain(|_, r| r.nr > nr - RECEIPTS as i64);
        Ok(Bought { got, me: self.state() })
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
        self.save.candy += gain;
        self.run.paid = true;
        self.run.gain = gain;
        self.run.first = first;
        Ok(self.paid())
    }
}

export_game!(GameLogic { actors: [Player], config_tables: ["num", "packs", "rivals", "cards"] });
