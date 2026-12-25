//! Runs without a network: `builda logic test`.
use cysj_logic_sdk::testworld::TestWorld;
use cysj_logic_sdk::Game;
use game_logic::{Bought, Card, DuelPaid, GameLogic, Joined, MailRow, Opened, Paid, Save, State};
use serde_json::json;

type World = TestWorld<GameLogic>;
const MATCH_MS: u64 = 60_000;
const DAY_MS: u64 = 86_400_000;

fn rich(w: &mut World, candy: i64) -> cysj_logic_sdk::ActorRef {
    let p = w.player("p1");
    w.call::<State>(&p, "load", json!(null)).unwrap();
    let mut s: Save = w.key(&p, "save").unwrap();
    s.candy = candy;
    s.copies = Some([("sock".to_string(), 1)].into());
    w.set_key(&p, "save", s);
    p
}
fn load(w: &mut World, p: &cysj_logic_sdk::ActorRef) -> State {
    w.call(p, "load", json!(null)).unwrap()
}
fn refused<T: std::fmt::Debug, E: std::fmt::Debug>(r: Result<T, E>, code: &str) {
    let e = format!("{:?}", r.unwrap_err());
    assert!(e.contains(code), "{e} is not {code}");
}

#[test]
fn manifest_is_valid() {
    GameLogic::describe().validate(false).unwrap();
}

#[test]
fn a_new_player_gets_the_starting_set() {
    let mut w = World::new();
    let p = w.player("p1");
    let s = load(&mut w, &p);
    assert_eq!((s.candy, s.won, s.team.len(), s.lv.len()), (2060, 0, 8, 9));
    assert_eq!(load(&mut w, &p).candy, 2060); // the present comes once
    assert!(s.lv.values().all(|&l| l == 1) && s.run.is_empty());
}

#[test]
fn level_up_pays_once_and_checks_the_purse() {
    let mut w = World::new();
    let p = rich(&mut w, 100);
    for _ in 0..2 {
        let s: State = w.call(&p, "level_up", json!({"k": "sock", "to": 2})).unwrap();
        assert_eq!((s.candy, s.lv["sock"]), (40, 2));
    }
    refused(w.call::<State>(&p, "level_up", json!({"k": "sock", "to": 3})), "too_poor");
    refused(w.call::<State>(&p, "level_up", json!({"k": "sock", "to": 9})), "bad_level");
    refused(w.call::<State>(&p, "level_up", json!({"k": "ted", "to": 2})), "not_owned");
}

#[test]
fn a_team_is_eight_different_creatures_you_own() {
    let mut w = World::new();
    let p = w.player("p1");
    let ok = ["jack", "sock", "crumb", "brolly", "peeper", "prickle", "waxy", "molar"];
    let s: State = w.call(&p, "set_team", json!(ok)).unwrap();
    assert_eq!(s.team, ok);
    let (mut twice, mut stranger) = (ok, ok);
    twice[0] = "sock";
    stranger[0] = "ted";
    refused(w.call::<State>(&p, "set_team", json!(twice)), "bad_team");
    refused(w.call::<State>(&p, "set_team", json!(stranger)), "bad_team");
    refused(w.call::<State>(&p, "set_team", json!(ok[1..])), "bad_team");
    assert_eq!(load(&mut w, &p).team, ok);
}

#[test]
fn repeating_a_pack_request_shows_the_same_cards_for_one_price() {
    let mut w = World::new();
    let p = rich(&mut w, 240);
    let a: Bought = w.call(&p, "buy_pack", json!({"pack": 1, "id": "request-1"})).unwrap();
    let b: Bought = w.call(&p, "buy_pack", json!({"pack": 1, "id": "request-1"})).unwrap();
    assert_eq!((a.got.len(), a.me.candy), (3, 0));
    assert_eq!((&a.got, a.me.lv), (&b.got, b.me.lv));
    refused(w.call::<Bought>(&p, "buy_pack", json!({"pack": 0, "id": "request-2"})), "too_poor");
    refused(w.call::<Bought>(&p, "buy_pack", json!({"pack": 9, "id": "request-2"})), "unknown_row");
    refused(w.call::<Bought>(&p, "buy_pack", json!({"pack": 0, "id": "a:b,c:d:e"})), "bad_id");
}

#[test]
fn packs_follow_the_printed_odds_and_a_full_save_still_loads() {
    let mut w = World::new();
    let p = rich(&mut w, 10_000_000);
    let (mut rare, mut common, n) = (0, 0, 1500);
    for i in 0..n {
        let b: Bought = w.call(&p, "buy_pack", json!({"pack": 2, "id": format!("request-{i}")})).unwrap();
        let is = |c: &Card, l: &[&str]| l.contains(&c.k.as_str());
        assert!(is(&b.got[3], &["hoover", "needle", "chill", "plug", "snip", "nell", "manor", "cuckoo", "toast", "bin", "tv", "hat", "snow", "kite", "icicle", "rider", "bolt", "tense", "tub", "ted", "bed", "piano", "washer", "rattle"]), "last card {:?}", b.got[3]);
        rare += b.got[..3].iter().filter(|c| is(c, &["tub", "ted", "bed", "piano", "washer", "rattle"])).count();
        common += b.got[..3].iter().filter(|c| is(c, &["ticktock", "sock", "crumb", "brolly", "molar", "moth", "knit", "web", "rat", "sprout", "dust", "fish", "tin", "gloop"])).count();
    }
    let pct = |c: usize| c as f64 * 100.0 / (n * 3) as f64;
    assert!((pct(rare) - 7.0).abs() < 1.5 && (pct(common) - 40.0).abs() < 3.0, "{} {}", pct(rare), pct(common));
    let s = load(&mut w, &p);
    assert!(s.lv.len() == 54 && s.lv.values().all(|&l| l == 1) && s.copies["sock"] > 100);
    assert!(w.warnings().is_empty(), "{:?}", w.warnings());
}

#[test]
fn a_match_pays_once_and_unlocks_the_next_rival() {
    let mut w = World::new();
    let p = w.player("p1");
    refused(w.call::<String>(&p, "start_match", 1i64), "rival_locked");
    for (foe, gain, gift) in [(0i64, 70, None), (1, 90, Some("hoover"))] {
        let id: String = w.call(&p, "start_match", foe).unwrap();
        refused(w.call::<Paid>(&p, "finish_match", json!({"id": id, "win": true})), "too_soon");
        w.advance_ms(MATCH_MS);
        let before = load(&mut w, &p).candy;
        for _ in 0..2 {
            let r: Paid = w.call(&p, "finish_match", json!({"id": id, "win": true})).unwrap();
            assert_eq!((r.gain, r.first, r.gift.as_deref()), (gain, true, gift));
            assert_eq!((r.me.candy, r.me.won), (before + gain, foe + 1));
        }
    }
}

#[test]
fn rematches_and_losses_pay_less_and_an_old_match_pays_nothing() {
    let mut w = World::new();
    let p = w.player("p1");
    let mut play = |foe: i64, win: bool| {
        let id: String = w.call(&p, "start_match", foe).unwrap();
        w.advance_ms(MATCH_MS);
        w.call::<Paid>(&p, "finish_match", json!({"id": id, "win": win})).unwrap()
    };
    let r = play(0, false);
    assert_eq!((r.gain, r.first, r.me.won), (15, false, 0));
    play(0, true);
    let r = play(0, true);
    assert_eq!((r.gain, r.first, r.me.won), (35, false, 1));
    let old: String = w.call(&p, "start_match", 1i64).unwrap();
    let _: String = w.call(&p, "start_match", 1i64).unwrap();
    w.advance_ms(MATCH_MS);
    refused(w.call::<Paid>(&p, "finish_match", json!({"id": old, "win": true})), "unknown_match");
}

#[test]
fn a_gift_you_already_own_becomes_candy() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    let mut s: Save = w.key(&p, "save").unwrap();
    s.won = 1;
    s.lv.insert("hoover".into(), 3);
    w.set_key(&p, "save", s);
    let id: String = w.call(&p, "start_match", 1i64).unwrap();
    w.advance_ms(MATCH_MS);
    let r: Paid = w.call(&p, "finish_match", json!({"id": id, "win": true})).unwrap();
    assert_eq!((r.gain, r.gift, r.me.lv["hoover"]), (190, None, 3));
}

#[test]
fn only_the_battle_server_pays_an_online_battle_and_only_ten_a_day() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    refused(w.call::<DuelPaid>(&p, "duel_done", json!({"match": "m0", "win": true})), "forbidden_caller");
    for _ in 0..2 {
        assert_eq!(w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": "m0", "win": true})).unwrap().gain, 50);
    }
    assert_eq!(load(&mut w, &p).candy, 50);
    for i in 1..10 {
        let m = format!("m{i}");
        assert_eq!(w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": m, "win": false})).unwrap().gain, 10);
    }
    assert_eq!(w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": "m10", "win": true})).unwrap().gain, 0);
    assert_eq!(load(&mut w, &p).candy, 140);
}

#[test]
fn battles_count_for_missions_and_the_ranking() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    let q = w.player("p2");
    w.call::<State>(&q, "load", json!(null)).unwrap();
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 2, "id": "claim-0001"})), "not_done");
    w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": "m0", "win": true})).unwrap();
    w.call_as_room::<DuelPaid>("r", &q, "duel_done", json!({"match": "m0", "win": false})).unwrap();
    w.run_until_idle();
    let s = load(&mut w, &p);
    assert_eq!((s.points, s.q.fights, s.q.wins, s.q.duels, s.q.total), (30, 1, 1, 1, 1));
    // Three cards, once, and a repeated request shows the same three.
    let a: Bought = w.call(&p, "claim", json!({"mission": 2, "id": "claim-0002"})).unwrap();
    let b: Bought = w.call(&p, "claim", json!({"mission": 2, "id": "claim-0002"})).unwrap();
    assert_eq!((a.got.len(), &a.got), (3, &b.got));
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 2, "id": "claim-0003"})), "claimed");
    for (i, coins, cards) in [(7, 50, 0), (8, 75, 0), (9, 100, 0), (10, 0, 1)] {
        let had = load(&mut w, &p).candy;
        let t: Bought = w.call(&p, "claim", json!({"mission": i, "id": format!("lesson-{i}-a")})).unwrap(); // tutorials pay coins, the last one a pack
        assert_eq!((t.me.candy - had >= coins, t.got.len()), (true, cards));
        if cards == 0 { assert_eq!(t.me.candy, had + coins); }
        refused(w.call::<Bought>(&p, "claim", json!({"mission": i, "id": format!("lesson-{i}-b")})), "claimed");
    }
    w.call::<()>(&q, "board", json!(null)).unwrap();
    w.run_until_idle();
    let e = format!("{:?}", w.events("p2"));
    assert!(e.contains("p1") && e.contains("30") && e.contains("rank"), "{e}");
    // Next day the daily missions start over; points stay.
    w.advance_ms(DAY_MS);
    let s = load(&mut w, &p);
    assert_eq!((s.points, s.q.wins, s.q.total, s.q.got.len()), (30, 0, 1, 4)); // the four tutorials stay done
}

#[test]
fn a_save_from_before_the_present_gets_it_once() {
    let mut w = World::new();
    let p = rich(&mut w, 300);
    let mut s: Save = w.key(&p, "save").unwrap();
    s.welcomed = None;
    w.set_key(&p, "save", s);
    for _ in 0..2 {
        assert_eq!(load(&mut w, &p).candy, 2300);
    }
}

#[test]
fn the_daily_present_pays_once_a_day_and_a_pack_on_day_seven() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    let mut candy = 0;
    for (i, pay) in [50, 60, 80, 100, 120, 150].into_iter().enumerate() {
        candy += pay;
        for t in 0..2 {
            let r: Bought = w.call(&p, "daily", json!(format!("daily-{i}-{t}"))).unwrap();
            assert_eq!((r.got.len(), r.me.candy, r.me.q.logins), (0, candy, i as i64 + 1));
        }
        w.advance_ms(DAY_MS);
    }
    let a: Bought = w.call(&p, "daily", json!("daily-pack")).unwrap();
    let b: Bought = w.call(&p, "daily", json!("daily-pack")).unwrap();
    assert_eq!((a.got.len(), &a.got), (3, &b.got));
    w.advance_ms(DAY_MS * 3); // a missed day loses nothing
    let r: Bought = w.call(&p, "daily", json!("daily-again")).unwrap();
    assert_eq!((r.me.q.logins, r.me.candy - a.me.candy), (8, 50));
}

#[test]
fn the_first_pack_of_each_kind_guarantees_a_good_card() {
    let cards: serde_json::Value = serde_json::from_str(include_str!("../config/cards.json")).unwrap();
    let rarity = |k: &str| (0..4).find(|i| cards[i.to_string()].as_array().unwrap().iter().any(|c| c == k)).unwrap();
    for (pack, least) in [(1, 1), (3, 2), (2, 3)] {
        for seed in 0..25 {
            let mut w = World::new();
            let p = w.player(&format!("p{seed}"));
            w.call::<State>(&p, "load", json!(null)).unwrap();
            let r: Bought = w.call(&p, "buy_pack", json!({"pack": pack, "id": format!("first-{seed}-aa")})).unwrap();
            assert!(rarity(&r.got.last().unwrap().k) >= least, "{pack}: {:?}", r.got);
            assert_eq!(r.me.firsts, [pack]);
        }
    }
}

#[test]
fn every_level_takes_more_coins_and_more_copies() {
    let mut w = World::new();
    let p = rich(&mut w, 1000);
    w.call::<State>(&p, "level_up", json!({"k": "sock", "to": 2})).unwrap();
    refused(w.call::<State>(&p, "level_up", json!({"k": "sock", "to": 3})), "no_copies");
    let mut s: Save = w.key(&p, "save").unwrap();
    s.copies = Some([("sock".to_string(), 3)].into());
    w.set_key(&p, "save", s);
    let s: State = w.call(&p, "level_up", json!({"k": "sock", "to": 3})).unwrap();
    assert_eq!((s.candy, s.copies["sock"], s.lv["sock"]), (850, 1, 3));
}

#[test]
fn players_seen_lately_are_online_and_old_ones_are_cleared() {
    let mut w = World::new();
    let (p, q) = (rich(&mut w, 0), w.player("p2"));
    let online = |w: &World, id: &str| w.events(id).iter().rev().find(|e| e["name"] == "online").map(|e| e["data"]["n"].as_u64().unwrap());
    let here = |w: &mut World, a, first: bool| {
        w.call::<()>(a, "here", json!(first)).unwrap();
        w.run_until_idle();
    };
    here(&mut w, &p, true);
    here(&mut w, &q, true);
    assert_eq!(online(&w, "p2"), Some(2));
    // Still here: a second check-in does not count anyone twice.
    w.advance_ms(45_000);
    here(&mut w, &q, false);
    assert_eq!(online(&w, "p2"), Some(2));
    // p1 closed the game.
    w.advance_ms(90_000);
    here(&mut w, &q, false);
    assert_eq!(online(&w, "p2"), Some(1));
    assert_eq!(w.sorted_index("here").len(), 2);
    w.advance_ms(DAY_MS + 60_000);
    here(&mut w, &q, true);
    assert_eq!(w.sorted_index("here").iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["p2"]);
}

#[test]
fn everyone_hears_how_many_players_are_looking_for_a_battle() {
    let mut w = World::new();
    let (p, q) = (rich(&mut w, 0), w.player("p2"));
    let heard = |w: &World| w.topic_events("seek").last().map(|e| e["data"]["n"].as_u64().unwrap());
    let seek = |w: &mut World, a, on: bool| {
        w.call::<()>(a, "seek", json!(on)).unwrap();
        w.run_until_idle();
    };
    seek(&mut w, &p, true);
    assert_eq!(heard(&w), Some(1));
    // Saying it again counts nobody twice.
    w.advance_ms(20_000);
    seek(&mut w, &p, true);
    assert_eq!(heard(&w), Some(1));
    seek(&mut w, &q, true);
    assert_eq!(heard(&w), Some(2));
    seek(&mut w, &q, false);
    assert_eq!(heard(&w), Some(1));
    // p1 closed the game without a word.
    w.advance_ms(60_000);
    seek(&mut w, &q, true);
    assert_eq!(heard(&w), Some(1));
    w.advance_ms(DAY_MS + 60_000);
    seek(&mut w, &q, true);
    assert_eq!(w.sorted_index("seek").iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["p2"]);
}

#[test]
fn settings_are_kept_and_an_older_save_has_none() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    assert_eq!(load(&mut w, &p).prefs, "");
    let mine = "{\"name\":\"小明\",\"lang\":\"zh\"}";
    w.call::<State>(&p, "set_prefs", json!(mine)).unwrap();
    let s = load(&mut w, &p);
    assert_eq!((s.prefs.as_str(), s.candy), (mine, 0));
    refused(w.call::<State>(&p, "set_prefs", json!("x".repeat(1001))), "bad_prefs");
    assert_eq!(load(&mut w, &p).prefs, mine);
}

// ---------- Night Mail ----------
fn eight() -> serde_json::Value {
    json!({"face": "sock", "team": ["ticktock", "sock", "crumb", "brolly", "peeper", "prickle", "waxy", "molar"]})
}
fn letters(w: &mut World, p: &cysj_logic_sdk::ActorRef) -> Vec<MailRow> {
    w.call(p, "mails", json!(null)).unwrap()
}
/// Two players and the letter between them. The second to come starts.
fn paired(w: &mut World) -> (cysj_logic_sdk::ActorRef, cysj_logic_sdk::ActorRef, cysj_logic_sdk::ActorRef) {
    let (a, b, post) = (w.player("a"), w.player("b"), w.entity("Post", "post-1"));
    let first: Joined = w.call_entity(&a, &post, "join", eight()).unwrap();
    assert!(!first.paired);
    let second: Joined = w.call_entity(&b, &post, "join", eight()).unwrap();
    assert_eq!((second.paired, &second.id), (true, &first.id));
    w.run_until_idle();
    let night = w.entity("Night", &first.id);
    (a, b, night)
}
fn sent(n: i64) -> serde_json::Value {
    json!({"n": n, "from": if n == 0 { "{0}" } else { "" }, "evs": format!("[{n}]"), "now": format!("{{{}}}", n + 1), "over": false, "win": -1})
}

#[test]
fn two_players_take_turns_by_letter() {
    let mut w = World::new();
    let (a, b, night) = paired(&mut w);
    assert_eq!((letters(&mut w, &a)[0].st, letters(&mut w, &b)[0].st), (0, 1));
    refused(w.call_entity::<i64>(&a, &night, "turn", sent(0)), "not_your_turn");
    assert_eq!(w.call_entity::<i64>(&b, &night, "turn", sent(0)).unwrap(), 1);
    assert_eq!(w.call_entity::<i64>(&b, &night, "turn", sent(0)).unwrap(), 1); // sent twice, counted once
    w.run_until_idle();
    assert_eq!((letters(&mut w, &a)[0].st, letters(&mut w, &b)[0].st), (1, 0));
    let o: Opened = w.call_entity(&a, &night, "read", json!(null)).unwrap();
    assert_eq!((o.me, o.n, o.from.as_str(), o.evs.as_str(), o.now.as_str()), (1, 1, "{0}", "[0]", "{1}"));
    assert_eq!(w.call_entity::<i64>(&a, &night, "turn", sent(1)).unwrap(), 2);
    let o: Opened = w.call_entity(&b, &night, "read", json!(null)).unwrap();
    assert_eq!((o.me, o.from.as_str(), o.now.as_str()), (0, "{1}", "{2}"));
    let c = w.player("c");
    refused(w.call_entity::<Opened>(&c, &night, "read", json!(null)), "not_yours");
    refused(w.call_entity::<()>(&c, &night, "give_up", json!(null)), "not_yours");
}

#[test]
fn a_finished_letter_pays_both_once() {
    let mut w = World::new();
    let (a, b, night) = paired(&mut w);
    let (ca, cb) = (load(&mut w, &a).candy, load(&mut w, &b).candy);
    for n in 0..6 {
        let p = if n % 2 == 0 { &b } else { &a };
        w.call_entity::<i64>(p, &night, "turn", sent(n)).unwrap();
    }
    let mut end = sent(6);
    end["over"] = json!(true);
    end["win"] = json!(0);
    for _ in 0..2 {
        w.call_entity::<i64>(&b, &night, "turn", end.clone()).unwrap();
        w.run_until_idle();
    }
    let extra = json!({"id": letters(&mut w, &a)[0].id, "n": 17, "st": 2, "win": 1, "pay": true, "foe": "", "face": "", "turn": 1});
    assert!(w.call::<()>(&a, "mail_note", extra).is_err()); // a player cannot write their own news
    assert_eq!((load(&mut w, &a).candy - ca, load(&mut w, &b).candy - cb), (15, 35));
    let (la, lb) = (letters(&mut w, &a), letters(&mut w, &b));
    assert_eq!((la[0].st, la[0].win, lb[0].win, lb[0].gain), (2, -1, 1, 35));
    assert_eq!((la[0].foe.as_str(), lb[0].foe.as_str(), la[0].face.as_str()), ("b", "a", "sock"));
    refused(w.call_entity::<i64>(&a, &night, "turn", sent(7)), "over");
    w.call::<()>(&a, "mail_drop", &lb[0].id).unwrap();
    assert!(letters(&mut w, &a).is_empty());
}

#[test]
fn two_silent_days_lose_the_letter() {
    let mut w = World::new();
    let (a, b, night) = paired(&mut w);
    w.advance_ms(DAY_MS + DAY_MS / 2);
    w.call_entity::<i64>(&b, &night, "turn", sent(0)).unwrap(); // starts the two days again
    w.advance_ms(DAY_MS + DAY_MS / 2);
    assert_eq!(letters(&mut w, &a)[0].st, 1);
    w.advance_ms(DAY_MS / 2 + 60_000);
    let (la, lb) = (letters(&mut w, &a), letters(&mut w, &b));
    assert_eq!((la[0].win, lb[0].win, lb[0].gain), (-1, 1, 0)); // too short to pay
    w.advance_ms(8 * DAY_MS);
    refused(w.call_entity::<Opened>(&a, &night, "read", json!(null)), "not_ready");
}

#[test]
fn five_letters_can_wait_at_once() {
    let mut w = World::new();
    let (a, b, post) = (w.player("a"), w.player("b"), w.entity("Post", "post-1"));
    let mut ids = vec![];
    for _ in 0..5 {
        let j: Joined = w.call_entity(&a, &post, "join", eight()).unwrap();
        assert!(!j.paired && !ids.contains(&j.id)); // nobody is paired with themselves
        ids.push(j.id);
        w.advance_ms(1000);
    }
    refused(w.call_entity::<Joined>(&a, &post, "join", eight()), "desk_full");
    w.run_until_idle();
    assert_eq!(letters(&mut w, &a).len(), 5);
    assert!(!w.call_entity::<bool>(&b, &post, "cancel", &ids[0]).unwrap()); // only its owner takes a letter back
    assert!(w.call_entity::<bool>(&a, &post, "cancel", &ids[1]).unwrap());
    // The oldest goes first, each to one rival only.
    for (who, id) in [("b", 0), ("c", 2), ("d", 3), ("e", 4)] {
        let p = w.player(who);
        assert_eq!(w.call_entity::<Joined>(&p, &post, "join", eight()).unwrap(), Joined { id: ids[id].clone(), paired: true });
    }
    let f = w.player("f");
    assert!(!w.call_entity::<Joined>(&f, &post, "join", eight()).unwrap().paired);
    w.run_until_idle();
    let l = letters(&mut w, &a);
    assert_eq!(l.len(), 4);
    let mut foes: Vec<_> = l.iter().map(|m| m.foe.as_str()).collect();
    foes.sort();
    assert_eq!(foes, ["b", "c", "d", "e"]);
    // The battles do not touch each other.
    let night = w.entity("Night", &ids[0]);
    w.call_entity::<i64>(&b, &night, "turn", sent(0)).unwrap();
    w.run_until_idle();
    assert_eq!(letters(&mut w, &a).iter().filter(|m| m.st == 1).map(|m| m.foe.clone()).collect::<Vec<_>>(), ["b"]);
}

#[test]
fn a_letter_can_be_called_back_or_given_up() {
    let mut w = World::new();
    let (a, post) = (w.player("a"), w.entity("Post", "post-1"));
    let j: Joined = w.call_entity(&a, &post, "join", eight()).unwrap();
    w.run_until_idle();
    assert_eq!(letters(&mut w, &a).len(), 1);
    assert!(w.call_entity::<bool>(&a, &post, "cancel", &j.id).unwrap());
    w.run_until_idle();
    assert!(letters(&mut w, &a).is_empty());
    refused(w.call_entity::<Joined>(&a, &post, "join", json!({"face": "sock", "team": ["sock"]})), "bad_team");
    // Whoever waited two days is not paired any more.
    w.call_entity::<Joined>(&a, &post, "join", eight()).unwrap();
    w.advance_ms(2 * DAY_MS);
    let b = w.player("b");
    assert!(!w.call_entity::<Joined>(&b, &post, "join", eight()).unwrap().paired);
    w.run_until_idle();
    assert!(letters(&mut w, &a).is_empty());
    let mut w = World::new();
    let (a, b, night) = paired(&mut w);
    w.call_entity::<()>(&a, &night, "give_up", json!(null)).unwrap();
    w.run_until_idle();
    assert_eq!((letters(&mut w, &a)[0].win, letters(&mut w, &b)[0].win), (-1, 1));
}

#[test]
fn the_christmas_event_counts_points_only_while_it_runs() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    let num: serde_json::Value = serde_json::from_str(include_str!("../config/num.json")).unwrap();
    let join = num["all"]["evJoin"].as_i64().unwrap();
    let (from, to) = (num["all"]["eventFrom"].as_i64().unwrap(), num["all"]["eventTo"].as_i64().unwrap());
    let win = |w: &mut World, n: i64| {
        w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": format!("x{n}"), "win": true})).unwrap();
        w.run_until_idle();
    };
    let now = w.now_ms() as i64;
    if now < from {
        win(&mut w, 0);
        assert_eq!(load(&mut w, &p).q.gifts, 0);
        w.advance_ms((from - now) as u64);
    }
    let had = load(&mut w, &p).q.gifts;
    win(&mut w, 1);
    w.advance_ms(DAY_MS); // a new day keeps the count
    let s = load(&mut w, &p);
    assert_eq!((s.q.gifts, s.q.wins), (had + 50, 0));
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 12, "id": "gift-00012"})), "not_done");
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 11, "id": "gift-early"})), "not_joined");
    refused(w.call::<Bought>(&p, "claim", json!({"mission": join, "id": "join-poor"})), "too_poor");
    let mut save: Save = w.key(&p, "save").unwrap();
    save.candy = 1000;
    w.set_key(&p, "save", save);
    let s = load(&mut w, &p);
    let j: Bought = w.call(&p, "claim", json!({"mission": join, "id": "join-0001"})).unwrap();
    assert_eq!((s.candy - j.me.candy, j.got.len()), (300, 0));
    refused(w.call::<Bought>(&p, "claim", json!({"mission": join, "id": "join-0002"})), "claimed");
    let s = load(&mut w, &p);
    let a: Bought = w.call(&p, "claim", json!({"mission": 11, "id": "gift-00011"})).unwrap();
    assert_eq!((a.me.candy - s.candy, a.got.len()), (0, 1));
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 11, "id": "gift-0011b"})), "claimed");
    let left = to - w.now_ms() as i64;
    w.advance_ms(left as u64);
    win(&mut w, 2);
    assert_eq!(load(&mut w, &p).q.gifts, had + 50);
}

/// The last present: 1500 points, a card of its own that packs never hold and that levels up with coins alone.
#[test]
fn the_last_christmas_present_is_a_card() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    let num: serde_json::Value = serde_json::from_str(include_str!("../config/num.json")).unwrap();
    let from = num["all"]["eventFrom"].as_i64().unwrap();
    let now = w.now_ms() as i64;
    if now < from {
        w.advance_ms((from - now) as u64);
    }
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 35, "id": "last-0001"})), "not_done");
    for n in 0..30 {
        w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": format!("y{n}"), "win": true})).unwrap();
        w.run_until_idle();
    }
    w.call::<Bought>(&p, "claim", json!({"mission": num["all"]["evJoin"], "id": "last-join"})).unwrap();
    let b: Bought = w.call(&p, "claim", json!({"mission": 35, "id": "last-0002"})).unwrap();
    assert_eq!(b.got, vec![Card { k: "gift".into(), from: 0, to: 1, n: 0 }]);
    assert_eq!(b.me.lv["gift"], 1);
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 35, "id": "last-0003"})), "claimed");
    let s: State = w.call(&p, "level_up", json!({"k": "gift", "to": 2})).unwrap();
    assert_eq!((s.lv["gift"], b.me.candy - s.candy), (2, 60));
}
