import SwiftUI

@main
struct LearnOSApp: App {
    init() {
        // A developer install can seed the address once. Keep any server
        // already selected on this iPad and never persist UI test overrides.
        let defaults = UserDefaults.standard
        if defaults.string(forKey: "server")?.isEmpty != false,
           let initial = defaults.string(forKey: "initialServer"), let server = ServerAddress(initial) {
            defaults.set(server.url.absoluteString, forKey: "server")
        }
    }

    var body: some Scene {
        WindowGroup { Workspace() }
    }
}

private struct Workspace: View {
    @AppStorage("server") private var address = ""
    @State private var settings = false
    @State private var retry = UUID()
    @State private var failure: String?

    var body: some View {
        Group {
            if let server = ServerAddress(address) {
                if let failure {
                    ContentUnavailableView {
                        Label("无法打开 LearnOS", systemImage: "network.slash")
                    } description: {
                        Text(server.url.absoluteString)
                        Text(failure)
                    } actions: {
                        Button("重新连接") { connect(server) }.buttonStyle(.borderedProminent)
                        Button("更改服务器") { settings = true }
                    }
                } else {
                    StudyView(server: server, settings: { settings = true }, failed: { failure = $0 })
                        // StudyController handles docked keyboards without shrinking
                        // the whole page for the Pencil shortcuts bar.
                        .ignoresSafeArea(.all, edges: .vertical)
                        .id(retry)
                }
            } else {
                ServerForm(initial: "", connect: connect)
            }
        }
        .sheet(isPresented: $settings) {
            ServerForm(initial: address, connect: connect)
        }
    }

    private func connect(_ server: ServerAddress) {
        address = server.url.absoluteString
        failure = nil
        retry = UUID()
        settings = false
    }
}

private struct ServerForm: View {
    @Environment(\.dismiss) private var dismiss
    let initial: String
    let connect: (ServerAddress) -> Void
    @State private var input = ""
    @State private var invalid = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Image(systemName: "book.pages.fill")
                        .font(.largeTitle).foregroundStyle(.tint).accessibilityHidden(true)
                    Text("连接 LearnOS").font(.largeTitle.bold())
                    Text("输入你平时打开 LearnOS 的网址。连接后可登录已有账户，继续练习。")
                        .foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("服务器地址").font(.headline)
                        TextField("https://learn.example.com", text: $input)
                            .accessibilityLabel("服务器地址")
                            .keyboardType(.URL).textContentType(.URL)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .submitLabel(.go).onSubmit(submit)
                            .padding(12).background(.background, in: RoundedRectangle(cornerRadius: 12))
                            .onChange(of: input) { invalid = false }
                        if invalid {
                            Text("请填写 HTTPS 站点根地址，或局域网 HTTP 地址。请勿包含账号、密码或路径。")
                                .foregroundStyle(.red)
                        } else if input.lowercased().hasPrefix("http://") {
                            Label("HTTP 连接未加密，请仅在可信局域网使用。", systemImage: "exclamationmark.triangle")
                                .font(.callout)
                        }
                    }
                    Button(action: submit) {
                        Text("连接").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                    .disabled(input.isEmpty)
                }
                .frame(maxWidth: 440).padding(28).padding(.vertical, 24)
                .frame(maxWidth: .infinity)
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .toolbar {
                if !initial.isEmpty {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                }
            }
        }
        .onAppear { input = initial }
    }

    private func submit() {
        guard let server = ServerAddress(input) else { invalid = true; return }
        connect(server)
    }
}
