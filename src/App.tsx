import {
  SignInButton,
  SignUpButton,
  SignedIn,
  SignedOut,
  UserButton,
  useUser,
} from '@insforge/react';
import './App.css';

function App() {
  const { user } = useUser();

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-black text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-2xl bg-white/10 backdrop-blur-lg rounded-2xl p-8 shadow-2xl border border-white/20 transition-all hover:shadow-cyan-500/20">

        <header className="flex justify-between items-center mb-12">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-cyan-500 rounded-lg flex items-center justify-center font-bold text-xl shadow-lg shadow-cyan-500/50">
              AI
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Chat Engine</h1>
          </div>

          <SignedIn>
            <div className="bg-white/10 px-4 py-2 rounded-full border border-white/10 flex items-center gap-3 hover:bg-white/20 transition-colors cursor-pointer">
              <span className="text-sm text-gray-300">Logged in</span>
              <UserButton />
            </div>
          </SignedIn>
        </header>

        <main className="text-center py-10">
          <SignedOut>
            <h2 className="text-5xl font-extrabold mb-6 bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-blue-500">
              Unlock the Future of Chat
            </h2>
            <p className="text-gray-400 text-lg mb-10 max-w-md mx-auto leading-relaxed">
              Sign in to experience seamless, intelligent conversations powered by InsForge backend infrastructure.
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
          </SignedOut>

          <SignedIn>
            <div className="py-8">
              <div className="inline-block p-4 rounded-full bg-green-500/20 mb-6">
                <svg className="w-12 h-12 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h2 className="text-4xl font-bold mb-4">You're In!</h2>
              <p className="text-xl text-cyan-300 mb-2">Welcome back,</p>
              <p className="text-2xl font-medium text-white bg-white/5 inline-block px-6 py-2 rounded-lg border border-white/10">
                {user?.email}
              </p>

              <div className="mt-12 opacity-50 flex flex-col items-center">
                <div className="animate-pulse w-8 h-8 border-b-2 border-r-2 border-white rotate-45 mb-4"></div>
                <p className="text-sm">Start chatting below...</p>
              </div>
            </div>
          </SignedIn>
        </main>
      </div>

      <footer className="mt-12 text-gray-500 text-sm">
        Powered by InsForge &copy; {new Date().getFullYear()}
      </footer>
    </div>
  );
}

export default App;
