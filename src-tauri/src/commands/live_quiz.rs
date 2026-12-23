//! Live Quiz and Live Poll: a small web page on the classroom network.
//! Learners open it on their phones (same Wi-Fi or a hotspot), join with a
//! name and answer what the teacher shows on the projector: a quiz question
//! with a right answer, a poll without one, or a short typed answer for a
//! word cloud. Only the quiz page
//! and its three small calls are served; nothing else of the app can be
//! reached from the network. Everything is kept in memory and is gone when
//! the quiz is stopped or the app closes.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use axum::{
    extract::{DefaultBodyLimit, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};

const PAGE: &str = include_str!("live_quiz_page.html");
const MAX_PLAYERS: usize = 200;
const MAX_NAME: usize = 24;
const MAX_CHOICES: usize = 4;
const MAX_POLL_CHOICES: usize = 6;
/// Longest typed answer for a word cloud.
const MAX_WORDS: usize = 40;
/// Easy ports to type when a phone cannot scan the QR code.
const PORTS: [u16; 5] = [8090, 8091, 8092, 8093, 8094];
/// Extra time for a phone's answer to arrive after the timer ends.
const GRACE_MS: u64 = 1500;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Lobby,
    Question,
    Reveal,
    Ended,
}

/// What the open question asks for.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Multiple choice with a right answer and points.
    Quiz,
    /// Multiple choice without a right answer.
    Poll,
    /// A short typed answer for a word cloud.
    Words,
}

#[derive(Debug)]
struct Player {
    id: String,
    name: String,
    score: i64,
    last_points: i64,
    last_correct: Option<bool>,
}

#[derive(Debug, Clone)]
struct Answer {
    choice: usize,
    ms: u64,
    text: Option<String>,
}

#[derive(Debug)]
struct Quiz {
    session: String,
    phase: Phase,
    kind: Kind,
    number: u32,
    total: u32,
    text: String,
    choices: Vec<String>,
    /// 0 means no time limit.
    limit_ms: u64,
    opened: Option<Instant>,
    correct: Option<usize>,
    players: Vec<Player>,
    answers: HashMap<String, Answer>,
}

impl Quiz {
    fn new() -> Self {
        Quiz {
            session: uuid::Uuid::new_v4().simple().to_string(),
            phase: Phase::Lobby,
            kind: Kind::Quiz,
            number: 0,
            total: 0,
            text: String::new(),
            choices: Vec::new(),
            limit_ms: 0,
            opened: None,
            correct: None,
            players: Vec::new(),
            answers: HashMap::new(),
        }
    }

    fn elapsed_ms(&self) -> u64 {
        self.opened.map(|t| t.elapsed().as_millis() as u64).unwrap_or(0)
    }

    fn join(&mut self, raw: &str) -> Result<(String, String), &'static str> {
        if self.phase == Phase::Ended {
            return Err("The quiz is over.");
        }
        if self.players.len() >= MAX_PLAYERS {
            return Err("The quiz is full.");
        }
        let name = clean_name(raw).ok_or("Type your name first.")?;
        let name = unique_name(&name, self.players.iter().map(|p| p.name.as_str()));
        let id = uuid::Uuid::new_v4().simple().to_string();
        self.players.push(Player {
            id: id.clone(),
            name: name.clone(),
            score: 0,
            last_points: 0,
            last_correct: None,
        });
        Ok((id, name))
    }

    fn can_answer(&self, id: &str, number: u32, ms: u64) -> Result<(), &'static str> {
        if !self.players.iter().any(|p| p.id == id) {
            return Err("Join again.");
        }
        if self.phase != Phase::Question || number != self.number {
            return Err("This question is closed.");
        }
        if self.limit_ms > 0 && ms > self.limit_ms + GRACE_MS {
            return Err("Time is up.");
        }
        if self.answers.contains_key(id) {
            return Err("You already answered.");
        }
        Ok(())
    }

    fn answer(&mut self, id: &str, number: u32, choice: usize, ms: u64) -> Result<(), &'static str> {
        self.can_answer(id, number, ms)?;
        if self.kind == Kind::Words {
            return Err("Type your answer.");
        }
        if choice >= self.choices.len() {
            return Err("Pick one of the answers.");
        }
        let ms = if self.limit_ms > 0 { ms.min(self.limit_ms) } else { ms };
        self.answers.insert(id.to_string(), Answer { choice, ms, text: None });
        Ok(())
    }

    fn answer_text(&mut self, id: &str, number: u32, raw: &str, ms: u64) -> Result<(), &'static str> {
        self.can_answer(id, number, ms)?;
        if self.kind != Kind::Words {
            return Err("Pick one of the answers.");
        }
        let text = clean_words(raw).ok_or("Type your answer first.")?;
        self.answers.insert(id.to_string(), Answer { choice: 0, ms, text: Some(text) });
        Ok(())
    }

    fn open_question(&mut self, number: u32, total: u32, text: String, choices: Vec<String>, limit_ms: u64) {
        self.open(Kind::Quiz, number, total, text, choices, limit_ms);
    }

    fn open(&mut self, kind: Kind, number: u32, total: u32, text: String, choices: Vec<String>, limit_ms: u64) {
        self.kind = kind;
        self.phase = Phase::Question;
        self.number = number;
        self.total = total;
        self.text = text;
        self.choices = choices;
        self.limit_ms = limit_ms;
        self.opened = Some(Instant::now());
        self.correct = None;
        self.answers.clear();
    }

    /// Ends a poll or word-cloud question: no right answer, no points.
    fn close(&mut self) {
        if self.phase == Phase::Question {
            self.phase = Phase::Reveal;
            self.correct = None;
        }
    }

    fn reveal(&mut self, correct: usize, max_points: i64) {
        if self.phase != Phase::Question || self.kind != Kind::Quiz {
            return;
        }
        self.phase = Phase::Reveal;
        self.correct = Some(correct);
        for p in &mut self.players {
            match self.answers.get(&p.id) {
                Some(a) if a.choice == correct => {
                    let got = points(max_points, a.ms, self.limit_ms);
                    p.score += got;
                    p.last_points = got;
                    p.last_correct = Some(true);
                }
                Some(_) => {
                    p.last_points = 0;
                    p.last_correct = Some(false);
                }
                None => {
                    p.last_points = 0;
                    p.last_correct = None;
                }
            }
        }
    }

    /// 1-based place of a score (ties share a place).
    fn rank_of(&self, score: i64) -> usize {
        1 + self.players.iter().filter(|p| p.score > score).count()
    }

    fn view_for(&self, id: &str) -> PlayerView {
        let me = self.players.iter().find(|p| p.id == id);
        let answer = me.and_then(|p| self.answers.get(&p.id));
        let showing = matches!(self.phase, Phase::Question | Phase::Reveal);
        PlayerView {
            session: self.session.clone(),
            known: me.is_some(),
            name: me.map(|p| p.name.clone()).unwrap_or_default(),
            phase: self.phase,
            kind: self.kind,
            number: self.number,
            total: self.total,
            text: if showing { self.text.clone() } else { String::new() },
            choices: if showing { self.choices.clone() } else { Vec::new() },
            timed: self.limit_ms > 0,
            remaining_ms: self.remaining_ms(),
            my_choice: answer.filter(|a| a.text.is_none()).map(|a| a.choice),
            my_text: answer.and_then(|a| a.text.clone()),
            correct: if self.phase == Phase::Reveal { self.correct } else { None },
            last_points: me.map(|p| p.last_points).unwrap_or(0),
            last_correct: me.and_then(|p| p.last_correct),
            score: me.map(|p| p.score).unwrap_or(0),
            rank: me.map(|p| self.rank_of(p.score)).unwrap_or(0),
            players: self.players.len(),
        }
    }

    fn remaining_ms(&self) -> u64 {
        if self.phase == Phase::Question && self.limit_ms > 0 {
            self.limit_ms.saturating_sub(self.elapsed_ms())
        } else {
            0
        }
    }

    fn status(&self, info: &Running) -> LiveStatus {
        let mut counts = vec![0u32; self.choices.len()];
        let mut texts = Vec::new();
        for a in self.answers.values() {
            match &a.text {
                Some(t) => texts.push(t.clone()),
                None => {
                    if let Some(c) = counts.get_mut(a.choice) {
                        *c += 1;
                    }
                }
            }
        }
        LiveStatus {
            running: true,
            port: info.port,
            urls: info.urls.clone(),
            phase: self.phase,
            kind: self.kind,
            number: self.number,
            timed: self.limit_ms > 0,
            remaining_ms: self.remaining_ms(),
            answered: self.answers.len() as u32,
            counts,
            texts,
            players: self
                .players
                .iter()
                .map(|p| PlayerRow {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    score: p.score,
                    answered: self.answers.contains_key(&p.id),
                    last_points: p.last_points,
                    last_correct: p.last_correct,
                })
                .collect(),
        }
    }
}

/// Points for a right answer: the full amount for an instant answer, down to
/// half when it comes in as the timer ends.
pub fn points(max: i64, ms: u64, limit_ms: u64) -> i64 {
    if limit_ms == 0 {
        return max;
    }
    let frac = ms.min(limit_ms) as f64 / limit_ms as f64;
    (max as f64 * (1.0 - frac / 2.0)).round() as i64
}

/// A tidy display name: no control characters, single spaces, at most 24 characters.
fn clean_name(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let cut: String = cleaned.chars().take(MAX_NAME).collect();
    let cut = cut.trim().to_string();
    (!cut.is_empty()).then_some(cut)
}

/// A typed word-cloud answer on one line: no control characters, single
/// spaces, at most 40 characters.
fn clean_words(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let cut: String = cleaned.chars().take(MAX_WORDS).collect();
    let cut = cut.trim().to_string();
    (!cut.is_empty()).then_some(cut)
}

/// Adds " 2", " 3"… when the name is already taken.
fn unique_name<'a>(name: &str, taken: impl Iterator<Item = &'a str> + Clone) -> String {
    let used = |n: &str| taken.clone().any(|t| t.eq_ignore_ascii_case(n));
    if !used(name) {
        return name.to_string();
    }
    (2..)
        .map(|i| format!("{name} {i}"))
        .find(|n| !used(n))
        .unwrap_or_else(|| name.to_string())
}

#[derive(Serialize, Debug)]
struct PlayerView {
    session: String,
    known: bool,
    name: String,
    phase: Phase,
    kind: Kind,
    number: u32,
    total: u32,
    text: String,
    choices: Vec<String>,
    timed: bool,
    remaining_ms: u64,
    my_choice: Option<usize>,
    my_text: Option<String>,
    correct: Option<usize>,
    last_points: i64,
    last_correct: Option<bool>,
    score: i64,
    rank: usize,
    players: usize,
}

#[derive(Serialize, Debug)]
pub struct PlayerRow {
    id: String,
    name: String,
    score: i64,
    answered: bool,
    last_points: i64,
    last_correct: Option<bool>,
}

#[derive(Serialize, Debug)]
pub struct LiveStatus {
    running: bool,
    port: u16,
    urls: Vec<String>,
    phase: Phase,
    kind: Kind,
    number: u32,
    timed: bool,
    remaining_ms: u64,
    answered: u32,
    counts: Vec<u32>,
    /// Typed answers of a word-cloud question, without names.
    texts: Vec<String>,
    players: Vec<PlayerRow>,
}

impl LiveStatus {
    fn stopped() -> Self {
        LiveStatus {
            running: false,
            port: 0,
            urls: Vec::new(),
            phase: Phase::Lobby,
            kind: Kind::Quiz,
            number: 0,
            timed: false,
            remaining_ms: 0,
            answered: 0,
            counts: Vec::new(),
            texts: Vec::new(),
            players: Vec::new(),
        }
    }
}

struct Running {
    quiz: Arc<Mutex<Quiz>>,
    port: u16,
    urls: Vec<String>,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
}

static LIVE: Mutex<Option<Running>> = Mutex::new(None);

type Shared = Arc<Mutex<Quiz>>;

fn lock(quiz: &Shared) -> std::sync::MutexGuard<'_, Quiz> {
    quiz.lock().unwrap_or_else(|e| e.into_inner())
}

fn live() -> std::sync::MutexGuard<'static, Option<Running>> {
    LIVE.lock().unwrap_or_else(|e| e.into_inner())
}

/// The laptop's addresses on private networks (Wi-Fi, LAN, Mobile hotspot).
fn lan_addresses() -> Vec<Ipv4Addr> {
    let mut out: Vec<Ipv4Addr> = Vec::new();
    for target in [
        "192.168.1.1:9",
        "192.168.0.1:9",
        "10.0.0.1:9",
        "172.16.0.1:9",
        "192.168.137.2:9",
        "8.8.8.8:53",
    ] {
        let Ok(s) = std::net::UdpSocket::bind("0.0.0.0:0") else { continue };
        if s.connect(target).is_err() {
            continue;
        }
        if let Ok(SocketAddr::V4(a)) = s.local_addr() {
            let ip = *a.ip();
            if ip.is_private() && !out.contains(&ip) {
                out.push(ip);
            }
        }
    }
    out
}

fn no_store(mut r: Response) -> Response {
    r.headers_mut()
        .insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store"));
    r
}

async fn page() -> Response {
    no_store(
        (
            [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
            PAGE,
        )
            .into_response(),
    )
}

#[derive(Deserialize)]
struct JoinBody {
    name: String,
}

async fn join(State(q): State<Shared>, Json(body): Json<JoinBody>) -> Response {
    match lock(&q).join(&body.name) {
        Ok((id, name)) => no_store(Json(serde_json::json!({ "id": id, "name": name })).into_response()),
        Err(msg) => (StatusCode::BAD_REQUEST, msg).into_response(),
    }
}

#[derive(Deserialize)]
struct StateQuery {
    #[serde(default)]
    id: String,
}

async fn state(State(q): State<Shared>, Query(query): Query<StateQuery>) -> Response {
    no_store(Json(lock(&q).view_for(&query.id)).into_response())
}

#[derive(Deserialize)]
struct AnswerBody {
    id: String,
    number: u32,
    #[serde(default)]
    choice: usize,
    #[serde(default)]
    text: Option<String>,
}

async fn answer(State(q): State<Shared>, Json(body): Json<AnswerBody>) -> Response {
    let mut quiz = lock(&q);
    let ms = quiz.elapsed_ms();
    let result = match &body.text {
        Some(t) => quiz.answer_text(&body.id, body.number, t, ms),
        None => quiz.answer(&body.id, body.number, body.choice, ms),
    };
    match result {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(msg) => (StatusCode::CONFLICT, msg).into_response(),
    }
}

fn router(quiz: Shared) -> Router {
    Router::new()
        .route("/", get(page))
        .route("/api/join", post(join))
        .route("/api/state", get(state))
        .route("/api/answer", post(answer))
        .layer(DefaultBodyLimit::max(2048))
        .with_state(quiz)
}

async fn bind() -> Result<tokio::net::TcpListener, String> {
    for port in PORTS {
        if let Ok(l) = tokio::net::TcpListener::bind((IpAddr::V4(Ipv4Addr::UNSPECIFIED), port)).await {
            return Ok(l);
        }
    }
    tokio::net::TcpListener::bind((IpAddr::V4(Ipv4Addr::UNSPECIFIED), 0))
        .await
        .map_err(|e| format!("The quiz could not start: {e}"))
}

fn current_status() -> LiveStatus {
    let guard = live();
    match guard.as_ref() {
        Some(run) => lock(&run.quiz).status(run),
        None => LiveStatus::stopped(),
    }
}

/// Starts the quiz page (or reuses the running one). With `reset`, everyone
/// who joined before is removed and the quiz goes back to the lobby.
#[tauri::command(root = "omniget_ipc")]
pub async fn live_quiz_start(reset: bool) -> Result<LiveStatus, String> {
    {
        let mut guard = live();
        if let Some(run) = guard.as_mut() {
            if reset {
                *lock(&run.quiz) = Quiz::new();
            }
            run.urls = lan_addresses()
                .iter()
                .map(|ip| format!("http://{ip}:{}/", run.port))
                .collect();
            return Ok(lock(&run.quiz).status(run));
        }
    }
    let listener = bind().await?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let quiz: Shared = Arc::new(Mutex::new(Quiz::new()));
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    let app = router(quiz.clone());
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = rx.await;
            })
            .await;
    });
    let urls = lan_addresses()
        .iter()
        .map(|ip| format!("http://{ip}:{port}/"))
        .collect();
    let run = Running { quiz, port, urls, stop: Some(tx) };
    let status = lock(&run.quiz).status(&run);
    *live() = Some(run);
    Ok(status)
}

#[tauri::command(root = "omniget_ipc")]
pub fn live_quiz_status() -> LiveStatus {
    current_status()
}

#[tauri::command(root = "omniget_ipc")]
pub fn live_quiz_question(
    number: u32,
    total: u32,
    text: String,
    choices: Vec<String>,
    limit_secs: u32,
) -> Result<LiveStatus, String> {
    if !(2..=MAX_CHOICES).contains(&choices.len()) {
        return Err("A live quiz question needs 2 to 4 answers.".into());
    }
    {
        let guard = live();
        let run = guard.as_ref().ok_or("The quiz is not running.")?;
        let text: String = text.chars().take(600).collect();
        let choices = choices.into_iter().map(|c| c.chars().take(160).collect()).collect();
        lock(&run.quiz).open_question(number, total, text, choices, u64::from(limit_secs.clamp(5, 300)) * 1000);
    }
    Ok(current_status())
}

/// Opens a poll (`kind` "poll", 2 to 6 choices) or a word-cloud question
/// (`kind` "words", no choices). `limit_secs` 0 means no time limit.
#[tauri::command(root = "omniget_ipc")]
pub fn live_poll_open(
    number: u32,
    text: String,
    kind: String,
    choices: Vec<String>,
    limit_secs: u32,
) -> Result<LiveStatus, String> {
    let kind = match kind.as_str() {
        "poll" => Kind::Poll,
        "words" => Kind::Words,
        _ => return Err("Unknown kind of poll.".into()),
    };
    if kind == Kind::Poll && !(2..=MAX_POLL_CHOICES).contains(&choices.len()) {
        return Err("A poll needs 2 to 6 choices.".into());
    }
    let choices: Vec<String> = if kind == Kind::Words {
        Vec::new()
    } else {
        choices.into_iter().map(|c| c.chars().take(160).collect()).collect()
    };
    let limit_ms = if limit_secs == 0 { 0 } else { u64::from(limit_secs.clamp(5, 600)) * 1000 };
    {
        let guard = live();
        let run = guard.as_ref().ok_or("The room is not open.")?;
        let text: String = text.chars().take(600).collect();
        lock(&run.quiz).open(kind, number, 0, text, choices, limit_ms);
    }
    Ok(current_status())
}

/// Stops taking answers for the open poll or word-cloud question.
#[tauri::command(root = "omniget_ipc")]
pub fn live_poll_close() -> Result<LiveStatus, String> {
    {
        let guard = live();
        let run = guard.as_ref().ok_or("The room is not open.")?;
        lock(&run.quiz).close();
    }
    Ok(current_status())
}

#[tauri::command(root = "omniget_ipc")]
pub fn live_quiz_reveal(correct: usize, max_points: i64) -> Result<LiveStatus, String> {
    {
        let guard = live();
        let run = guard.as_ref().ok_or("The quiz is not running.")?;
        lock(&run.quiz).reveal(correct, max_points.clamp(0, 10_000));
    }
    Ok(current_status())
}

#[tauri::command(root = "omniget_ipc")]
pub fn live_quiz_kick(id: String) -> LiveStatus {
    if let Some(run) = live().as_ref() {
        let mut quiz = lock(&run.quiz);
        quiz.players.retain(|p| p.id != id);
        quiz.answers.remove(&id);
    }
    current_status()
}

#[tauri::command(root = "omniget_ipc")]
pub fn live_quiz_end() -> LiveStatus {
    if let Some(run) = live().as_ref() {
        lock(&run.quiz).phase = Phase::Ended;
    }
    current_status()
}

#[tauri::command(root = "omniget_ipc")]
pub fn live_quiz_stop() {
    if let Some(mut run) = live().take() {
        if let Some(tx) = run.stop.take() {
            let _ = tx.send(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn points_drop_to_half_by_the_end() {
        assert_eq!(points(1000, 0, 20_000), 1000);
        assert_eq!(points(1000, 10_000, 20_000), 750);
        assert_eq!(points(1000, 20_000, 20_000), 500);
        assert_eq!(points(1000, 99_000, 20_000), 500);
        assert_eq!(points(1000, 5, 0), 1000);
    }

    #[test]
    fn names_are_cleaned_and_made_unique() {
        assert_eq!(clean_name("  Juan \n  Dela\tCruz ").as_deref(), Some("Juan Dela Cruz"));
        assert_eq!(clean_name("   "), None);
        assert_eq!(clean_name(&"x".repeat(40)).map(|n| n.len()), Some(24));
        let taken = ["Ana", "ana 2"];
        assert_eq!(unique_name("ANA", taken.iter().copied()), "ANA 3");
        assert_eq!(unique_name("Ben", taken.iter().copied()), "Ben");
    }

    #[test]
    fn a_round_scores_right_answers_only() {
        let mut q = Quiz::new();
        let (a, _) = q.join("Ana").unwrap();
        let (b, _) = q.join("Ben").unwrap();
        let (c, _) = q.join("Cris").unwrap();
        assert!(q.answer(&a, 1, 0, 0).is_err(), "no question open yet");
        q.open_question(1, 5, "2 + 2?".into(), vec!["4".into(), "5".into()], 20_000);
        q.answer(&a, 1, 0, 0).unwrap();
        q.answer(&b, 1, 1, 1000).unwrap();
        assert!(q.answer(&a, 1, 1, 10).is_err(), "only the first answer counts");
        assert!(q.answer(&c, 1, 0, 30_000).is_err(), "too late");
        assert!(q.answer(&c, 2, 0, 0).is_err(), "wrong question");
        assert!(q.answer(&c, 1, 7, 0).is_err(), "no such answer");
        assert!(q.answer("nobody", 1, 0, 0).is_err());
        q.reveal(0, 1000);
        let ana = q.view_for(&a);
        assert_eq!((ana.score, ana.last_correct, ana.rank), (1000, Some(true), 1));
        let ben = q.view_for(&b);
        assert_eq!((ben.score, ben.last_correct, ben.correct), (0, Some(false), Some(0)));
        let cris = q.view_for(&c);
        assert_eq!((cris.last_correct, cris.rank), (None, 2));
        assert!(!q.view_for("nobody").known);
    }

    #[test]
    fn the_lobby_hides_the_question_and_the_end_closes_joining() {
        let mut q = Quiz::new();
        let (a, _) = q.join("Ana").unwrap();
        q.open_question(1, 1, "Secret".into(), vec!["a".into(), "b".into()], 10_000);
        assert_eq!(q.view_for(&a).text, "Secret");
        q.phase = Phase::Ended;
        assert!(q.view_for(&a).text.is_empty());
        assert!(q.join("Late").is_err());
    }

    #[test]
    fn a_poll_counts_choices_without_points() {
        let mut q = Quiz::new();
        let (a, _) = q.join("Ana").unwrap();
        let (b, _) = q.join("Ben").unwrap();
        q.open(Kind::Poll, 1, 0, "Lunch?".into(), vec!["Rice".into(), "Noodles".into(), "Bread".into()], 0);
        q.answer(&a, 1, 2, 999_999).unwrap();
        assert!(q.answer_text(&b, 1, "rice", 0).is_err(), "a poll takes a choice");
        q.answer(&b, 1, 2, 5).unwrap();
        let v = q.view_for(&a);
        assert_eq!((v.kind, v.timed, v.my_choice), (Kind::Poll, false, Some(2)));
        q.reveal(0, 1000);
        assert_eq!(q.phase, Phase::Question, "a poll has no right answer to reveal");
        q.close();
        assert_eq!(q.phase, Phase::Reveal);
        assert_eq!(q.view_for(&a).score, 0);
        assert_eq!(q.view_for(&a).correct, None);
    }

    #[test]
    fn a_word_cloud_keeps_short_typed_answers() {
        let mut q = Quiz::new();
        let (a, _) = q.join("Ana").unwrap();
        let (b, _) = q.join("Ben").unwrap();
        let (c, _) = q.join("Cris").unwrap();
        q.open(Kind::Words, 1, 0, "One word for today".into(), Vec::new(), 0);
        q.answer_text(&a, 1, "  Fun\n\tlesson ", 0).unwrap();
        assert!(q.answer(&b, 1, 0, 0).is_err(), "a word cloud takes text");
        assert!(q.answer_text(&b, 1, "   ", 0).is_err());
        q.answer_text(&b, 1, &"x".repeat(90), 0).unwrap();
        assert!(q.answer_text(&a, 1, "again", 0).is_err(), "only the first answer counts");
        let v = q.view_for(&a);
        assert_eq!((v.my_text.as_deref(), v.my_choice), (Some("Fun lesson"), None));
        let mut texts: Vec<String> = q.answers.values().filter_map(|x| x.text.clone()).collect();
        texts.sort();
        assert_eq!(texts[0], "Fun lesson");
        assert_eq!(texts[1].chars().count(), 40);
        assert!(q.view_for(&c).my_text.is_none());
    }

    #[test]
    fn the_page_only_calls_the_quiz() {
        for path in ["/api/join", "/api/state", "/api/answer"] {
            assert!(PAGE.contains(path), "{path}");
        }
        assert!(!PAGE.contains("__TAURI"));
    }
}
