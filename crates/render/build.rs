fn main() {
    #[cfg(feature = "server")]
    {
        let proto = "../../proto/render/v1/render.proto";
        println!("cargo:rerun-if-changed={proto}");
        let fds = protox::compile([proto], ["../../proto"]).expect("compile render.proto");
        tonic_prost_build::configure()
            .build_client(false)
            .compile_fds(fds)
            .expect("generate render.proto");
    }
}
