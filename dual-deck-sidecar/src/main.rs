use amv_dual_deck::server;

fn parse_port() -> u16 {
    let mut args = std::env::args().skip(1);
    let mut port = 47890u16;
    while let Some(arg) = args.next() {
        if arg == "--port" {
            if let Some(v) = args.next() {
                if let Ok(p) = v.parse::<u16>() {
                    port = p;
                }
            }
        }
    }
    port
}

#[tokio::main]
async fn main() {
    let port = parse_port();
    if let Err(err) = server::serve(port).await {
        eprintln!("amv-dual-deck failed: {err}");
        std::process::exit(1);
    }
}
