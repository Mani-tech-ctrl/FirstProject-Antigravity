import { useEffect, useState, useRef } from 'react';
import {
  SignInButton,
  SignUpButton,
  SignedIn,
  SignedOut,
  UserButton,
  useUser,
} from '@insforge/react';
import { insforge } from './lib/insforge';
import './App.css';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  file_url?: string | null;
  file_key?: string | null;
  file_type?: string | null;
}

interface Conversation {
  id: string;
  title: string;
  created_at: string;
}

function App() {
  const { user } = useUser();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);


  const fetchMessages = async () => {
    if (!conversationId) {
      setMessages([]);
      return;
    }

    const { data, error } = await insforge.database
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('fetchMessages error:', error);
    } else if (data) {
      setMessages(data as Message[]);
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Fetch all conversations for the user
  useEffect(() => {
    async function fetchConversations() {
      if (!user) return;

      const { data: convData, error: convError } = await insforge.database
        .from('conversations')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (convError) {
        console.error('Error fetching conversations:', convError);
        return;
      }

      if (convData) {
        setConversations(convData as Conversation[]);
        // Auto-select the most recent conversation if none is selected and we just loaded
        if (!conversationId && convData.length > 0) {
          setConversationId(convData[0].id);
        }
      }
    }

    fetchConversations();
  }, [user, conversationId]);

  // Fetch messages when the selected conversation changes
  useEffect(() => {
    fetchMessages();
  }, [conversationId]);

  const fileToBase64 = (file: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error("Failed to convert file to base64"));
        }
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const handleNewChat = () => {
    setConversationId(null);
    setMessages([]);
    setInput('');
    setSelectedFile(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !selectedFile) || isStreaming || !user) return;

    const userMessageContent = input.trim();
    const uploadedFileDetails = selectedFile;

    setInput('');
    setSelectedFile(null);
    setIsStreaming(true);

    let currentConversationId = conversationId;

    // Create a new conversation if one doesn't exist
    if (!currentConversationId) {
      const title = userMessageContent ? userMessageContent.substring(0, 30) + (userMessageContent.length > 30 ? '...' : '') : 'New Conversation';
      const { data, error } = await insforge.database
        .from('conversations')
        .insert([{ user_id: user.id, title }])
        .select()
        .single();

      if (error) {
        console.error('Error creating conversation:', error);
        setIsStreaming(false);
        return;
      }

      currentConversationId = data.id;
      setConversationId(data.id);
      setConversations(prev => [data, ...prev]);
    }

    // 1. Handle File Upload to bucket if selected
    let storageKey = null;
    let storageUrl = null;
    let fileType = null;
    let fileBase64Content = null;

    if (uploadedFileDetails) {
      const { data: uploadData, error: uploadError } = await insforge.storage
        .from('private-files')
        .uploadAuto(uploadedFileDetails);

      if (uploadError || !uploadData) {
        console.error("Error uploading file:", uploadError);
        setIsStreaming(false);
        return;
      }

      storageKey = uploadData.key;
      storageUrl = uploadData.url;
      fileType = uploadedFileDetails.type;

      try {
        fileBase64Content = await fileToBase64(uploadedFileDetails);
      } catch (e) {
        console.error("Error formatting base64 string:", e);
      }
    }

    const localUserMessageId = Date.now().toString();

    // 2. Add User Message to UI instantly
    const newUserMessage: Message = {
      id: localUserMessageId,
      role: 'user',
      content: userMessageContent,
      file_key: storageKey,
      file_url: storageUrl,
      file_type: fileType
    };

    setMessages((prev) => [...prev, newUserMessage]);

    // 3. Insert User Message to Database
    const dbContentText = storageKey ? `[Attached file: ${storageKey}]\n${userMessageContent}` : userMessageContent;

    const { data: insertedUserMsg, error: insertError } = await insforge.database
      .from('messages')
      .insert([{
        conversation_id: currentConversationId,
        role: 'user',
        content: dbContentText
      }])
      .select()
      .single();

    if (insertError) {
      console.error("Error inserting user message:", insertError);
    } else {
      setMessages((prev) =>
        prev.map(msg => msg.id === localUserMessageId ? { ...msg, id: insertedUserMsg.id } : msg)
      );
    }

    // 4. Setup Assistant Message in UI
    const localAssistantMessageId = (Date.now() + 1).toString();
    setMessages((prev) => [
      ...prev,
      { id: localAssistantMessageId, role: 'assistant', content: '' }
    ]);

    let fullAssistantResponse = '';

    try {
      // 5. Call AI SDK with previous context And File
      const chatMessages = [
        ...messages.map(m => ({ role: m.role, content: m.content })),
        { role: 'user', content: userMessageContent }
      ];

      const currentPromptContent: any[] = [];
      if (userMessageContent) {
        currentPromptContent.push({ type: 'text', text: userMessageContent });
      } else if (storageKey) {
        currentPromptContent.push({ type: 'text', text: "Please analyze this file." });
      }

      if (storageKey && fileBase64Content) {
        if (fileType?.startsWith('image/')) {
          currentPromptContent.push({
            type: 'image_url',
            image_url: { url: fileBase64Content }
          });
        } else {
          currentPromptContent.push({
            type: 'file',
            file: {
              filename: uploadedFileDetails!.name,
              file_data: fileBase64Content
            }
          });
        }
      }

      chatMessages.push({ role: 'user', content: currentPromptContent as any });

      const aiModel = (storageKey && fileType?.includes('pdf'))
        ? 'anthropic/claude-sonnet-4.5'
        : 'openai/gpt-4o-mini';

      const stream = await insforge.ai.chat.completions.create({
        model: aiModel,
        messages: chatMessages,
        stream: true,
        fileParser: { enabled: true }
      });

      for await (const chunk of stream) {
        if (chunk.choices[0]?.delta?.content) {
          const textChunk = chunk.choices[0].delta.content;
          fullAssistantResponse += textChunk;

          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === localAssistantMessageId
                ? { ...msg, content: fullAssistantResponse }
                : msg
            )
          );
        }
      }

      // 6. Insert Assistant Message to Database
      if (fullAssistantResponse) {
        const { data: insertedAssistantMsg, error: astInsertError } = await insforge.database
          .from('messages')
          .insert([{
            conversation_id: currentConversationId,
            role: 'assistant',
            content: fullAssistantResponse
          }])
          .select()
          .single();

        if (astInsertError) {
          console.error("Error inserting assistant message:", astInsertError);
        } else {
          setMessages((prev) =>
            prev.map(msg => msg.id === localAssistantMessageId ? { ...msg, id: insertedAssistantMsg.id } : msg)
          );
          await fetchMessages();
        }
      }
    } catch (error) {
      console.error('Error during AI chat:', error);
    } finally {
      setIsStreaming(false);
    }
  };

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100 font-sans">
      <SignedOut>
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-gradient-to-br from-gray-900 via-gray-800 to-black">
          <div className="w-16 h-16 bg-cyan-500 rounded-2xl flex items-center justify-center font-bold text-3xl shadow-xl shadow-cyan-500/50 mb-8">
            AI
          </div>
          <h2 className="text-5xl font-extrabold mb-6 bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-blue-500">
            Welcome to my AI Chat application
          </h2>
          <p className="text-gray-400 text-lg mb-10 max-w-md mx-auto leading-relaxed">
            Sign in to experience seamless, intelligent conversations with powerful document analysis.
          </p>
          <div className="flex justify-center gap-4">
            <SignInButton>
              <button className="px-8 py-3 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-xl shadow-lg shadow-cyan-500/30 transition-all transform hover:-translate-y-1">
                Sign In
              </button>
            </SignInButton>
            <SignUpButton>
              <button className="px-8 py-3 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-xl border border-white/10 transition-all transform hover:-translate-y-1">
                Create Account
              </button>
            </SignUpButton>
          </div>
        </div>
      </SignedOut>

      <SignedIn>
        {/* Sidebar */}
        <div className="w-72 bg-gray-950 border-r border-gray-800 flex flex-col hidden md:flex shrink-0">
          <div className="p-4 flex items-center gap-3 border-b border-gray-800">
            <div className="w-8 h-8 bg-cyan-500 rounded-lg flex items-center justify-center font-bold text-sm shadow-lg shadow-cyan-500/50">
              AI
            </div>
            <h1 className="text-lg font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-blue-500">Chat Engine</h1>
          </div>

          <div className="p-4">
            <button
              onClick={handleNewChat}
              className="w-full py-2.5 px-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg flex items-center justify-center gap-2 transition-colors text-sm font-medium"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              New Chat
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1 scrollbar-thin scrollbar-thumb-gray-800 scrollbar-track-transparent">
            {conversations.length === 0 ? (
              <div className="text-gray-500 text-xs text-center mt-4">No conversations yet.</div>
            ) : (
              conversations.map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => setConversationId(conv.id)}
                  className={`w-full text-left px-3 py-3 rounded-lg text-sm truncate transition-colors flex items-center gap-3 ${conversationId === conv.id
                    ? 'bg-gray-800 text-white'
                    : 'text-gray-400 hover:bg-gray-800/50 hover:text-gray-200'
                    }`}
                >
                  <svg className="w-4 h-4 shrink-0 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                  </svg>
                  <span className="truncate">{conv.title || 'New Conversation'}</span>
                </button>
              ))
            )}
          </div>

          <div className="p-4 border-t border-gray-800">
            <div className="flex items-center gap-3 w-full px-2 py-2 bg-gray-900 rounded-lg border border-gray-800">
              <UserButton />
              <div className="text-xs text-gray-400 truncate flex-1">
                {user?.email || 'User Account'}
              </div>
            </div>
          </div>
        </div>

        {/* Main Chat Area */}
        <div className="flex-1 flex flex-col bg-gray-900 overflow-hidden relative">

          {/* Mobile Header (visible only on small screens) */}
          <div className="md:hidden p-4 border-b border-gray-800 flex justify-between items-center bg-gray-950">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 bg-cyan-500 rounded flex items-center justify-center font-bold text-xs shadow-lg">AI</div>
              <span className="font-semibold">Chat</span>
            </div>
            <div className="flex items-center gap-3">
              <button onClick={handleNewChat} className="p-2 bg-white/5 rounded">
                <svg className="w-4 h-4 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
              </button>
              <UserButton />
            </div>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-6 scrollbar-thin scrollbar-thumb-gray-800 scrollbar-track-transparent">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-gray-500">
                <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mb-4 border border-white/10">
                  <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                  </svg>
                </div>
                <h3 className="text-xl font-medium text-gray-300 mb-2">How can I help you today?</h3>
                <p className="text-sm text-center max-w-sm">Type a message or upload a document/image to get started.</p>
              </div>
            ) : (
              messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`flex gap-4 max-w-[85%] md:max-w-[75%] ${message.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>

                    {/* Role Avatar */}
                    <div className="shrink-0">
                      {message.role === 'assistant' ? (
                        <div className="w-8 h-8 rounded bg-cyan-600/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 mt-1">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                        </div>
                      ) : (
                        <div className="w-8 h-8 rounded bg-gray-700 mt-1 flex items-center justify-center text-gray-300">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                        </div>
                      )}
                    </div>

                    {/* Message Bubble */}
                    <div className="flex flex-col gap-2 min-w-0">
                      {message.file_key && (
                        <div className={`rounded-xl p-3 text-sm flex items-center gap-3 w-fit ${message.role === 'user' ? 'bg-cyan-900/40 border border-cyan-700/50' : 'bg-gray-800 border border-gray-700'}`}>
                          <div className="p-2 bg-black/20 rounded">
                            <svg className="w-5 h-5 text-cyan-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                            </svg>
                          </div>
                          <div className="flex flex-col">
                            <span className="font-medium text-gray-200">Attachment included</span>
                            <span className="text-xs text-gray-400 truncate max-w-[150px]">{message.file_key.split('/').pop()}</span>
                          </div>
                        </div>
                      )}

                      {message.content && (
                        <div
                          className={`px-5 py-3.5 whitespace-pre-wrap leading-relaxed ${message.role === 'user'
                            ? 'bg-gray-800 text-gray-100 rounded-2xl rounded-tr-sm border border-gray-700'
                            : 'text-gray-200 rounded-2xl rounded-tl-sm'
                            }`}
                        >
                          {message.content}
                        </div>
                      )}

                      {!message.content && message.role === 'assistant' && (
                        <div className="px-5 py-3.5 flex gap-1 items-center h-[52px]">
                          <span className="w-2 h-2 bg-gray-500 rounded-full animate-bounce"></span>
                          <span className="w-2 h-2 bg-gray-500 rounded-full animate-bounce [animation-delay:0.2s]"></span>
                          <span className="w-2 h-2 bg-gray-500 rounded-full animate-bounce [animation-delay:0.4s]"></span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
            <div ref={messagesEndRef} className="h-4" />
          </div>

          {/* Input Area */}
          <div className="p-4 bg-gradient-to-t from-gray-900 via-gray-900 to-transparent sticky bottom-0">
            <div className="max-w-4xl mx-auto w-full relative">

              {/* Selected File Preview Box */}
              {selectedFile && (
                <div className="absolute bottom-[calc(100%+0.5rem)] left-0 bg-gray-800 border border-gray-700 p-3 rounded-xl flex items-center gap-3 shadow-xl max-w-sm animate-in fade-in slide-in-from-bottom-2">
                  <div className="p-2 bg-gray-900 rounded-lg">
                    <svg className="w-6 h-6 text-cyan-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                  </div>
                  <div className="flex col min-w-0 pr-4">
                    <span className="text-sm font-medium text-gray-200 truncate block">{selectedFile.name}</span>
                    <span className="text-xs text-gray-500 block">{(selectedFile.size / 1024).toFixed(1)} KB</span>
                  </div>
                  <button type="button" onClick={() => setSelectedFile(null)} className="absolute right-2 top-2 p-1 text-gray-500 hover:text-white hover:bg-gray-700 rounded transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmit} className="relative shadow-2xl">
                <div className="flex items-end gap-2 bg-gray-800 border border-gray-700 rounded-2xl p-2 focus-within:ring-1 focus-within:ring-cyan-500/50 focus-within:border-cyan-500/50 transition-all">

                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    className="hidden"
                    accept=".pdf,image/*"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-3 text-gray-400 hover:text-cyan-400 hover:bg-gray-700 rounded-xl transition-colors shrink-0 mb-0.5"
                    title="Attach file"
                  >
                    <svg className="w-[22px] h-[22px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                    </svg>
                  </button>

                  <textarea
                    rows={1}
                    value={input}
                    onChange={(e) => {
                      setInput(e.target.value);
                      // Auto-resize textarea logic
                      e.target.style.height = 'auto';
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmit(e as any);
                      }
                    }}
                    placeholder="Message InsForge AI..."
                    className="w-full bg-transparent border-0 resize-none py-3.5 px-2 focus:ring-0 text-white placeholder-gray-500 max-h-[200px] overflow-y-auto scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent"
                    disabled={isStreaming}
                    style={{ minHeight: '52px' }}
                  />

                  <button
                    type="submit"
                    disabled={(!input.trim() && !selectedFile) || isStreaming}
                    className={`p-3 rounded-xl flex items-center justify-center shrink-0 mb-0.5 transition-all ${(!input.trim() && !selectedFile) || isStreaming
                      ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                      : 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-lg shadow-cyan-500/20'
                      }`}
                  >
                    {isStreaming ? (
                      <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    ) : (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                      </svg>
                    )}
                  </button>
                </div>
              </form>
              <div className="text-center text-xs text-gray-500 mt-2">
                © 2026 HeyChat All rights reserved.
              </div>
            </div>
          </div>
        </div>
      </SignedIn>
    </div>
  );
}

export default App;
