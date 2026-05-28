<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;

use App\Models\Room;
use App\Models\Chat;
use App\Events\WebRTCSignal;
use App\Events\EmojiReaction;
use App\Events\ChatMessageSent;
use Illuminate\Support\Str;
use Inertia\Inertia;

class RoomController extends Controller
{
    /**
     * Create a new room and redirect.
     */
    public function store(Request $request)
    {
        $roomId = (string) Str::uuid();

        Room::create([
            'id' => $roomId,
            'name' => $request->input('name', 'LDR Cinema Room'),
            'is_active' => true,
        ]);

        return redirect()->route('room.show', ['id' => $roomId, 'host' => 1]);
    }

    /**
     * Show the cinema room.
     */
    public function show(Request $request, $id)
    {
        $room = Room::findOrFail($id);

        $isHost = $request->query('host') == '1';

        $chats = Chat::where('room_id', $id)
            ->orderBy('created_at', 'asc')
            ->get();

        return Inertia::render('Room', [
            'room' => $room,
            'isHost' => $isHost,
            'initialChats' => $chats,
        ]);
    }

    /**
     * Handle WebRTC signaling.
     */
    public function signal(Request $request, $id)
    {
        $room = Room::findOrFail($id);
        
        // Broadcast signaling data (sdp or ice candidate) to other peers in the room
        broadcast(new WebRTCSignal($id, $request->input('signal')))->toOthers();

        return response()->json(['success' => true]);
    }

    /**
     * Handle floating emoji sync.
     */
    public function emoji(Request $request, $id)
    {
        $room = Room::findOrFail($id);
        $emoji = $request->input('emoji');

        // Broadcast emoji to everyone in the room
        broadcast(new EmojiReaction($id, $emoji))->toOthers();

        return response()->json(['success' => true]);
    }

    /**
     * Handle sending a chat message.
     */
    public function chat(Request $request, $id)
    {
        $room = Room::findOrFail($id);

        $request->validate([
            'sender_name' => 'required|string|max:255',
            'message' => 'required|string|max:1000',
        ]);

        $chat = Chat::create([
            'room_id' => $id,
            'sender_name' => $request->input('sender_name'),
            'message' => $request->input('message'),
        ]);

        // Broadcast chat message to others in the room
        broadcast(new ChatMessageSent($id, $chat))->toOthers();

        return response()->json($chat);
    }
}
