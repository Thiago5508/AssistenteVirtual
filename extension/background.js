let socket = null;

function connect() {
    socket = new WebSocket('ws://localhost:3002');

    socket.onopen = () => console.log('Conectado ao Electron');
    
    socket.onmessage = (event) => {
        // Envia dados vindos do Electron para as abas ativas, se necessário
        chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, { data: event.data });
            }
        });

     try {
        const action = JSON.parse(event.data); // O Electron envia { type: "CLICK", text: "Enviar" }

        // Localiza a aba que o usuário está olhando agora
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, action);
            } else {
                console.error("Nenhuma aba ativa encontrada.");
            }
        });
    } catch (e) {
        console.error("Erro ao processar comando do Electron:", e);
    } 
    };

    socket.onclose = () => {
        console.log('Conexão fechada. Tentando reconectar...');
        setTimeout(connect, 3000); // Tentativa de reconexão
    };
}

connect();